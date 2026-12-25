mod cache;
mod certificates;
mod console;
mod disk_metrics;
mod dns;
mod github;
mod github_store;
mod history;
mod inventory;
mod metrics_agent;
mod metrics_protocol;
mod project_history;
mod projects;
mod publication;
mod remote;
mod supabase_data;
mod upstream;
mod websites;

use std::{env, io, net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::json;

#[derive(Clone)]
struct App {
    cache: cache::Cache,
    disk_metrics: disk_metrics::DiskMetrics,
    metrics_agents: metrics_agent::MetricsAgents,
    remote: remote::Remote,
    http: reqwest::Client,
    publications: publication::Queue,
    project_history: project_history::ProjectHistory,
    websites: websites::Websites,
    github_store: github_store::Store,
    supabase: Option<(String, String)>,
    internal_token: Option<Arc<str>>,
}

impl App {
    fn from_env(history_path: PathBuf) -> Result<Self, Box<dyn std::error::Error>> {
        let supabase = setting("SUPABASE_INTERNAL_URL")
            .or_else(|| setting("VITE_SUPABASE_URL"))
            .zip(setting("VITE_SUPABASE_PUBLISHABLE_KEY"));
        Ok(Self {
            cache: cache::Cache::new(
                &setting("REDIS_URL").unwrap_or_else(|| "redis://127.0.0.1:6379".into()),
            )?,
            disk_metrics: disk_metrics::DiskMetrics::from_env(),
            metrics_agents: metrics_agent::MetricsAgents::from_env(),
            remote: remote::Remote::new(PathBuf::from(
                setting("DEV_CHECK_SCRIPTS_DIR").unwrap_or_else(|| "scripts".into()),
            )),
            http: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(8))
                .build()?,
            supabase,
            publications: publication::Queue::new(history_path),
            project_history: project_history::ProjectHistory::from_env(),
            websites: websites::Websites::from_env()?,
            github_store: github_store::Store::from_env(),
            internal_token: setting("DEV_CHECK_INTERNAL_TOKEN").map(Arc::from),
        })
    }
}

fn setting(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.is_empty())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt().init();
    let history_path = PathBuf::from(
        setting("MACHINE_HISTORY_FILE").unwrap_or_else(|| ".data/machine-history.json".into()),
    );
    let app = App::from_env(history_path.clone())?;
    let history = history::History::new(history_path);
    let address = setting("DEV_CHECK_BACKEND_BIND").unwrap_or_else(|| "127.0.0.1:3010".into());
    let address: SocketAddr = address.parse()?;
    if !address.ip().is_loopback() && app.internal_token.is_none() {
        return Err(invalid_data(
            "DEV_CHECK_INTERNAL_TOKEN is required for a non-loopback bind address",
        )
        .into());
    }
    let listener = tokio::net::TcpListener::bind(address).await?;
    tracing::info!(address = %listener.local_addr()?, "backend listening");
    let collector = history.spawn(app.clone());
    let publisher = app.publications.spawn(app.clone());
    let disk_collectors = disk_metrics::DiskMetrics::spawn(&app);
    let router = router(app, history);
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown())
        .await?;
    collector.abort();
    publisher.abort();
    for collector in disk_collectors {
        collector.abort();
    }
    Ok(())
}

fn router(app: App, history: history::History) -> Router {
    let internal = Router::new()
        .route("/internal/inventory", get(inventory::read))
        .route(
            "/internal/inventory/invalidate",
            post(inventory::invalidate),
        )
        .route("/internal/storage", get(disk_metrics::storage))
        .route(
            "/internal/storage/delete-backups",
            post(disk_metrics::delete_backups),
        )
        .route("/internal/history", get(history::read))
        .route(
            "/internal/projects/{environment}/{project}/history",
            get(project_history::read),
        )
        .route("/internal/ssh", post(remote::run))
        .route("/internal/console/{environment}", get(console::upgrade))
        .route("/internal/dns/snapshot", post(dns::snapshot))
        .route("/internal/dns/check", post(dns::check))
        .route("/internal/dns/create", post(dns::create))
        .route("/internal/dns/delete", post(dns::delete))
        .route(
            "/internal/publications/{name}",
            get(publication::read).post(publication::enqueue),
        )
        .route(
            "/internal/supabase/auth/v1/{*path}",
            get(upstream::auth).post(upstream::auth),
        )
        .route(
            "/internal/github/{*path}",
            get(upstream::github).post(upstream::github),
        )
        .route("/internal/websites/metadata", post(websites::metadata))
        .route("/internal/websites/measure", post(websites::measure))
        .route("/internal/repositories", post(github::read))
        .route(
            "/internal/projects/{environment}/{name}/containers",
            post(projects::containers),
        )
        .route("/internal/trash", post(projects::trash))
        .route(
            "/internal/projects/{environment}/{name}/files",
            post(projects::files),
        )
        .route(
            "/internal/dev-projects/{name}/create",
            post(projects::create),
        )
        .route(
            "/internal/dev-projects/{name}/archive",
            post(projects::archive),
        )
        .route("/internal/github-store/key", get(github_store::key))
        .route("/internal/github-store/read", post(github_store::read))
        .route("/internal/github-store/write", post(github_store::write))
        .layer(DefaultBodyLimit::max(6 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(app.clone(), internal_only));
    Router::new()
        .route("/api/health", get(health))
        .route("/health/ready", get(ready))
        .merge(internal)
        .layer(axum::Extension(history))
        .with_state(app)
}

async fn shutdown() {
    #[cfg(unix)]
    {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = signal.recv() => {} }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}

async fn internal_only(State(app): State<App>, request: Request, next: Next) -> Response {
    if request.headers().contains_key(header::ORIGIN)
        || request.headers().contains_key("sec-fetch-site")
        || app.internal_token.as_ref().is_some_and(|token| {
            request
                .headers()
                .get("x-dev-check-token")
                .is_none_or(|presented| {
                    presented.len() != token.len()
                        || !openssl::memcmp::eq(presented.as_bytes(), token.as_bytes())
                })
        })
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    response
}

async fn health(State(app): State<App>) -> Response {
    let healthy = match app.supabase {
        Some((url, key)) => app
            .http
            .get(format!("{}/auth/v1/health", url.trim_end_matches('/')))
            .header("apikey", key)
            .timeout(Duration::from_secs(3))
            .send()
            .await
            .is_ok_and(|response| response.status().is_success()),
        None => false,
    };
    health_response(healthy)
}

async fn ready(State(app): State<App>) -> Response {
    health_response(app.cache.reachable().await)
}

fn health_response(healthy: bool) -> Response {
    let (status, label) = if healthy {
        (StatusCode::OK, "ok")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "unavailable")
    };
    (
        status,
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "status": label })),
    )
        .into_response()
}

fn unavailable(error: impl std::fmt::Display) -> StatusCode {
    tracing::warn!(%error, "backend operation failed");
    StatusCode::SERVICE_UNAVAILABLE
}

fn timestamp_ms() -> i64 {
    time::OffsetDateTime::now_utc()
        .unix_timestamp_nanos()
        .div_euclid(1_000_000) as i64
}

fn timestamp_iso() -> String {
    use time::format_description::well_known::Rfc3339;
    time::OffsetDateTime::from_unix_timestamp_nanos(i128::from(timestamp_ms()) * 1_000_000)
        .expect("current time is representable")
        .format(&Rfc3339)
        .expect("current time has an RFC3339 representation")
}

type BoxError = Box<dyn std::error::Error + Send + Sync>;

fn invalid_data(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message)
}
