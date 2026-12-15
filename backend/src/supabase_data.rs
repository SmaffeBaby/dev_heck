use std::time::Duration;

use crate::{App, setting};

pub struct Database {
    url: String,
    key: String,
}

impl Database {
    pub fn from_env() -> Option<Self> {
        let url = setting("SUPABASE_INTERNAL_URL").or_else(|| setting("VITE_SUPABASE_URL"))?;
        let key =
            setting("SUPABASE_SECRET_KEY").or_else(|| setting("SUPABASE_SERVICE_ROLE_KEY"))?;
        Some(Self {
            url: format!("{}/rest/v1", url.trim_end_matches('/')),
            key,
        })
    }

    pub fn request(
        &self,
        app: &App,
        method: reqwest::Method,
        path: &str,
    ) -> reqwest::RequestBuilder {
        let request = app
            .http
            .request(method, format!("{}/{path}", self.url))
            .header("apikey", &self.key)
            .timeout(Duration::from_secs(4));
        if self.key.starts_with("sb_secret_") {
            request
        } else {
            request.bearer_auth(&self.key)
        }
    }
}

pub fn metrics_scope() -> &'static str {
    match setting("DEV_CHECK_METRICS_SCOPE").as_deref() {
        Some("development") => "development",
        _ => "production",
    }
}
