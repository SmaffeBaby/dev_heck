use std::{sync::Arc, time::Duration};

use bytes::Bytes;
use http_body_util::{BodyExt, Empty, Limited};
use hyper::{Request, client::conn::http1, header};
use hyper_util::rt::TokioIo;
use reqwest::Url;
use russh::client;
use tokio::{sync::Mutex, time::timeout};

use crate::{
    App, BoxError, invalid_data,
    metrics_protocol::Snapshot,
    remote::{Environment, PinnedKey, Remote},
    setting, timestamp_ms,
};

#[derive(Clone)]
pub struct MetricsAgents(Arc<[Option<Endpoint>; 2]>);

struct Endpoint {
    url: Url,
    token: String,
    ssh: Option<Mutex<Option<client::Handle<PinnedKey>>>>,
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
                let ssh = setting(&format!("{prefix}SSH")).as_deref() == Some("true");
                if ssh && !(url.scheme() == "http" && loopback) {
                    return Err(
                        invalid_data("SSH metrics agent must use a loopback HTTP URL").into(),
                    );
                }
                Ok(Some(Self {
                    url,
                    token,
                    ssh: ssh.then(|| Mutex::new(None)),
                }))
            }
            _ => {
                Err(invalid_data("metrics agent URL and token must be configured together").into())
            }
        }
    }

    async fn read(&self, app: &App, id: Environment) -> Result<Snapshot, BoxError> {
        let snapshot: Snapshot = if let Some(ssh) = &self.ssh {
            timeout(Duration::from_secs(10), self.read_ssh(ssh, id)).await??
        } else {
            app.http
                .get(self.url.clone())
                .bearer_auth(&self.token)
                .timeout(Duration::from_secs(3))
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?
        };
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

    async fn read_ssh(
        &self,
        ssh: &Mutex<Option<client::Handle<PinnedKey>>>,
        id: Environment,
    ) -> Result<Snapshot, BoxError> {
        let mut session = ssh.lock().await;
        if session.as_ref().is_none_or(|session| session.is_closed()) {
            *session = Some(Remote::connect(id).await?.0);
        }
        let connection = session.as_ref().expect("SSH session initialized");
        let port = self.url.port_or_known_default().unwrap_or(80);
        let channel = match connection
            .channel_open_direct_tcpip("127.0.0.1", u32::from(port), "127.0.0.1", 0)
            .await
        {
            Ok(channel) => channel,
            Err(error) => {
                if connection.is_closed() {
                    *session = None;
                }
                return Err(error.into());
            }
        };
        drop(session);
        let (mut sender, connection) =
            http1::handshake(TokioIo::new(channel.into_stream())).await?;
        tokio::spawn(async move {
            let _ = connection.await;
        });
        let request = Request::get(self.url.path())
            .header(header::HOST, format!("127.0.0.1:{port}"))
            .header(header::AUTHORIZATION, format!("Bearer {}", self.token))
            .header(header::CONNECTION, "close")
            .body(Empty::<Bytes>::new())?;
        let response = sender.send_request(request).await?;
        if !response.status().is_success() {
            return Err(invalid_data("metrics agent rejected SSH channel request").into());
        }
        let body = Limited::new(response.into_body(), 1024 * 1024)
            .collect()
            .await?
            .to_bytes();
        Ok(serde_json::from_slice(&body)?)
    }
}
