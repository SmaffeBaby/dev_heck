use std::{sync::Arc, time::Duration};

use reqwest::Url;

use crate::{
    App, BoxError, invalid_data, metrics_protocol::Snapshot, remote::Environment, setting,
    timestamp_ms,
};

#[derive(Clone)]
pub struct MetricsAgents(Arc<[Option<Endpoint>; 2]>);

struct Endpoint {
    url: Url,
    token: String,
}

impl MetricsAgents {
    pub fn from_env() -> Self {
        Self(Arc::new(Environment::ALL.map(
            |id| match Endpoint::from_env(id) {
                Ok(endpoint) => endpoint,
                Err(error) => {
                    tracing::warn!(%error, host=id.as_str(), "metrics agent configuration ignored");
                    None
                }
            },
        )))
    }

    pub async fn read(&self, app: &App, id: Environment) -> Option<Snapshot> {
        let endpoint = match id {
            Environment::Dev => &self.0[0],
            Environment::Crm => &self.0[1],
        }
        .as_ref()?;
        match endpoint.read(app, id).await {
            Ok(snapshot) => Some(snapshot),
            Err(error) => {
                tracing::debug!(%error, host=id.as_str(), "metrics agent unavailable; using SSH");
                None
            }
        }
    }
}

impl Endpoint {
    fn from_env(id: Environment) -> Result<Option<Self>, BoxError> {
        let prefix = format!("INVENTORY_{}_METRICS_", id.as_str().to_ascii_uppercase());
        let url = setting(&format!("{prefix}URL"));
        let token = setting(&format!("{prefix}TOKEN"));
        match (url, token) {
            (None, None) => Ok(None),
            (Some(url), Some(token)) => {
                let url =
                    Url::parse(&url).map_err(|_| invalid_data("invalid metrics agent URL"))?;
                let loopback = url.domain() == Some("localhost")
                    || url
                        .host_str()
                        .and_then(|host| {
                            host.trim_matches(['[', ']'])
                                .parse::<std::net::IpAddr>()
                                .ok()
                        })
                        .is_some_and(|address| address.is_loopback());
                if !(url.scheme() == "https" || (url.scheme() == "http" && loopback))
                    || !url.username().is_empty()
                    || url.password().is_some()
                    || url.query().is_some()
                    || url.fragment().is_some()
                {
                    return Err(
                        invalid_data("metrics agent URL requires HTTPS or loopback HTTP").into(),
                    );
                }
                Ok(Some(Self { url, token }))
            }
            _ => {
                Err(invalid_data("metrics agent URL and token must be configured together").into())
            }
        }
    }

    async fn read(&self, app: &App, id: Environment) -> Result<Snapshot, BoxError> {
        let snapshot: Snapshot = app
            .http
            .get(self.url.clone())
            .bearer_auth(&self.token)
            .timeout(Duration::from_secs(3))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let now = timestamp_ms();
        if snapshot.environment != id.as_str()
            || snapshot.collected_at < now - 45_000
            || snapshot.collected_at > now + 10_000
            || !(0.0..=100.0).contains(&snapshot.cpu_percent)
            || snapshot.memory.total_bytes == 0
            || snapshot.memory.used_bytes > snapshot.memory.total_bytes
        {
            return Err(invalid_data("stale or invalid metrics agent snapshot").into());
        }
        Ok(snapshot)
    }
}
