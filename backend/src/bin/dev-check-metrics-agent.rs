#[path = "metrics_agent/docker.rs"]
mod docker;
#[path = "../metrics_protocol.rs"]
mod metrics_protocol;
#[path = "metrics_agent/projects.rs"]
mod projects;

use std::{
    env, io,
    net::SocketAddr,
    path::PathBuf,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode, header},
    response::IntoResponse,
    routing::get,
};
use sysinfo::System;
use tokio::{
    sync::RwLock,
    time::{MissedTickBehavior, interval, timeout},
};

use metrics_protocol::{Memory, Snapshot};

type Error = Box<dyn std::error::Error + Send + Sync>;
const SAMPLE_INTERVAL: Duration = Duration::from_secs(15);
const MAX_AGE_MS: i64 = 45_000;

struct Agent {
    token: String,
    snapshot: RwLock<Option<Snapshot>>,
}

fn timestamp_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

async fn read(
    State(agent): State<Arc<Agent>>,
    headers: HeaderMap,
) -> Result<impl IntoResponse, StatusCode> {
    let presented = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    if !presented.is_some_and(|presented| {
        presented.len() == agent.token.len()
            && openssl::memcmp::eq(presented.as_bytes(), agent.token.as_bytes())
    }) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let snapshot = agent.snapshot.read().await;
    snapshot
        .as_ref()
        .filter(|value| timestamp_ms().saturating_sub(value.collected_at) < MAX_AGE_MS)
        .cloned()
        .map(|snapshot| ([(header::CACHE_CONTROL, "no-store")], Json(snapshot)))
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)
}

async fn collect(
    agent: Arc<Agent>,
    environment: String,
    project_root: PathBuf,
    mut system: System,
    mut docker: docker::Docker,
) {
    let mut ticks = interval(SAMPLE_INTERVAL);
    ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut initialized = false;
    loop {
        ticks.tick().await;
        // Keep the System instance across ticks so sysinfo can calculate CPU
        // usage from consecutive readings without scanning every process.
        system.refresh_cpu_usage();
        system.refresh_memory();
        let total_bytes = system.total_memory();
        let cores = system.cpus().len();
        let cpu_percent = system.global_cpu_usage() as f64;
        let collected_at = timestamp_ms();
        let mut snapshot = Snapshot {
            environment: environment.clone(),
            collected_at,
            memory: Memory {
                total_bytes,
                used_bytes: total_bytes.saturating_sub(system.available_memory()),
            },
            cpu_percent: cpu_percent.clamp(0.0, 100.0),
            containers: None,
            project_load: None,
            container_load: None,
        };
        match timeout(Duration::from_secs(8), docker.collect(cores)).await {
            Ok(Ok((rows, loads))) => {
                // A missing cgroup hierarchy must not look like zero Docker load.
                if rows.is_empty()
                    || loads.values().any(|entry| {
                        entry.load.ram_bytes.is_some() || entry.load.cpu_percent.is_some()
                    })
                {
                    match projects::collect(&environment, &project_root, &rows, &loads, total_bytes)
                        .await
                    {
                        Ok((projects, groups)) => {
                            snapshot.project_load = Some(projects);
                            snapshot.container_load = Some(groups);
                        }
                        Err(error) => tracing::warn!(%error, "project roots unavailable"),
                    }
                    snapshot.containers = Some(loads);
                }
            }
            Ok(Err(error)) => tracing::warn!(%error, "Docker metrics unavailable"),
            Err(_) => tracing::warn!("Docker metrics collection timed out"),
        }
        if initialized && total_bytes > 0 && cores > 0 && cpu_percent.is_finite() {
            *agent.snapshot.write().await = Some(snapshot);
        }
        initialized = true;
    }
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    tracing_subscriber::fmt().init();
    let environment = env::var("METRICS_AGENT_ENVIRONMENT")?;
    let default_root = match environment.as_str() {
        "dev" => "/home/devadmin/dev-projects",
        "crm" => "/home/magnat/magnat",
        _ => return Err(io::Error::other("METRICS_AGENT_ENVIRONMENT must be dev or crm").into()),
    };
    let project_root = env::var_os("METRICS_AGENT_PROJECT_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(default_root));
    let socket = env::var_os("METRICS_AGENT_DOCKER_SOCKET")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/var/run/docker.sock"));
    let token = env::var("METRICS_AGENT_TOKEN")?;
    if token.trim().is_empty() {
        return Err(io::Error::other("METRICS_AGENT_TOKEN is required").into());
    }
    let address: SocketAddr = env::var("METRICS_AGENT_BIND")
        .unwrap_or_else(|_| "127.0.0.1:3012".into())
        .parse()?;
    let system = System::new()?;
    let docker = docker::Docker::new(socket)?;
    let listener = tokio::net::TcpListener::bind(address).await?;
    let agent = Arc::new(Agent {
        token,
        snapshot: RwLock::new(None),
    });
    tracing::info!(address = %listener.local_addr()?, %environment, "metrics agent listening");
    let collector = tokio::spawn(collect(
        agent.clone(),
        environment,
        project_root,
        system,
        docker,
    ));
    let router = Router::new()
        .route("/v1/metrics", get(read))
        .with_state(agent);
    let result = axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await;
    collector.abort();
    Ok(result?)
}
