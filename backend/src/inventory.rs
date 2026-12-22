use axum::{
    Json,
    extract::{Query, State},
    http::StatusCode,
};
use futures_util::future::join_all;
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    App,
    cache::Entry,
    certificates,
    metrics_protocol::Snapshot,
    remote::{Environment, Script},
    timestamp_iso, timestamp_ms, unavailable,
};

const INVENTORY: &str = "dev-check:v1:inventory:snapshot";
const FRESH_MS: i64 = 20_000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    #[serde(default)]
    allow_stale: bool,
}

pub async fn read(State(app): State<App>, Query(options): Query<Options>) -> Json<Value> {
    if let Some(entry) = app.cache.get(INVENTORY).await {
        if age(&entry) < FRESH_MS {
            return Json(app.disk_metrics.overlay(entry.value).await);
        }
        if options.allow_stale && age(&entry) < 120_000 && has_available_host(&entry.value) {
            if let Ok(guard) = app.cache.inventory_refresh.clone().try_lock_owned() {
                let refresh_app = app.clone();
                tokio::spawn(async move {
                    let _guard = guard;
                    refresh(&refresh_app).await;
                });
            }
            return Json(app.disk_metrics.overlay(entry.value).await);
        }
    }
    let _guard = app.cache.inventory_refresh.lock().await;
    let inventory = refresh(&app).await;
    Json(app.disk_metrics.overlay(inventory).await)
}

async fn refresh(app: &App) -> Value {
    if let Some(entry) = app
        .cache
        .get(INVENTORY)
        .await
        .filter(|entry| age(entry) < FRESH_MS)
    {
        return entry.value;
    }
    let generation = app.cache.generation().await;
    let value = collect(app).await;
    store(app, INVENTORY, generation, value, 120).await
}

pub async fn invalidate(State(app): State<App>) -> Result<StatusCode, StatusCode> {
    for environment in Environment::ALL {
        app.disk_metrics.request_refresh(environment);
    }
    invalidate_cache(&app).await.map_err(unavailable)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn store(app: &App, key: &str, generation: Option<i64>, value: Value, ttl: u64) -> Value {
    let entry = Entry {
        collected_at: timestamp_ms(),
        value,
    };
    if let Some(generation) = generation {
        app.cache.put(key, generation, &entry, ttl).await;
    }
    entry.value
}

fn age(entry: &Entry) -> i64 {
    timestamp_ms().saturating_sub(entry.collected_at)
}

fn has_available_host(value: &Value) -> bool {
    value["hosts"]
        .as_array()
        .is_some_and(|hosts| hosts.iter().any(|host| host["available"] == true))
}

async fn collect(app: &App) -> Value {
    let (mut hosts, certificates, ports, public_sites) = tokio::join!(
        join_all(Environment::ALL.map(|env| host(app, env))),
        certificates::read(),
        app.remote
            .json(Environment::Crm, Script::Publish, &["published"], 22, true),
        app.remote
            .json(Environment::Dev, Script::PublicSite, &["list"], 22, true),
    );
    let ports = ports.ok().filter(|ports| {
        ports.as_object().is_some_and(|ports| {
            ports.iter().all(|(name, port)| {
                valid_project(name)
                    && port
                        .as_u64()
                        .is_some_and(|port| (1024..=65535).contains(&port) && port != 8443)
            })
        })
    });
    let public_sites = public_sites.ok();
    if let Some(projects) = hosts[0]["projects"].as_array_mut() {
        for project in projects.iter_mut().filter(|project| project.is_object()) {
            let Some(name) = project["name"].as_str() else {
                continue;
            };
            if matches!(name, "dev-check" | "photobank" | "spief_connect")
                || public_sites
                    .as_ref()
                    .and_then(|sites| sites.get(name))
                    .is_some()
            {
                project["publishedUrl"] = json!(format!(
                    "https://{}.app.devcheck.ru/",
                    name.replace('_', "-")
                ));
            } else if let Some(port) = ports
                .as_ref()
                .and_then(|ports| ports.get(name))
                .and_then(Value::as_u64)
            {
                project["publishedUrl"] = json!(format!("https://192.168.10.250:{port}/"));
            }
        }
    }
    json!({ "updatedAt": timestamp_iso(), "hosts": hosts, "certificates": certificates })
}

async fn host(app: &App, environment: Environment) -> Value {
    let (label, hostname) = match environment {
        Environment::Dev => ("Dev-projects", "dev-ubuntu-01"),
        Environment::Crm => ("CRM", "magnat-linux"),
    };
    let mut host = json!({
        "id": environment, "label": label, "hostname": hostname, "available": false,
        "disks": [], "memory": null, "cpuPercent": null, "dockerPortsAvailable": false, "projects": [],
    });
    let agent = app.metrics_agents.read(app, environment).await;
    let use_agent_containers = agent
        .as_ref()
        .and_then(|snapshot| snapshot.containers.as_ref())
        .is_some_and(|containers| {
            containers
                .values()
                .all(|container| container.load.ram_bytes.is_some())
        });
    let args = if use_agent_containers {
        vec![environment.as_str(), "metadata"]
    } else {
        vec![environment.as_str()]
    };
    if let Ok(Value::Object(metrics)) = app
        .remote
        .json(environment, Script::Inventory, &args, 38, true)
        .await
    {
        host.as_object_mut()
            .expect("host is an object")
            .extend(metrics);
    }
    if let Some(snapshot) = agent {
        host["memory"] = json!(snapshot.memory);
        host["cpuPercent"] = json!(snapshot.cpu_percent);
        if use_agent_containers && host["dockerPortsAvailable"] == true {
            overlay_container_memory(&mut host, &snapshot);
        }
    }
    host
}

fn overlay_container_memory(host: &mut Value, snapshot: &Snapshot) {
    let Some(containers) = &snapshot.containers else {
        return;
    };
    let Some(projects) = host["projects"].as_array_mut() else {
        return;
    };
    for project in projects {
        let Some(services) = project["services"].as_array_mut() else {
            continue;
        };
        let mut available = 0;
        let mut memory = 0u64;
        for service in services.iter_mut() {
            let ram_bytes = service["name"]
                .as_str()
                .and_then(|name| containers.get(name))
                .and_then(|container| container.load.ram_bytes);
            service["memoryBytes"] = json!(ram_bytes);
            if let Some(bytes) = ram_bytes {
                available += 1;
                memory = memory.saturating_add(bytes);
            }
        }
        let count = services.len();
        project["memoryBytes"] = if count == 0 || available > 0 {
            json!(memory)
        } else {
            Value::Null
        };
        project["memoryPartial"] = json!(available > 0 && available < count);
    }
}

pub fn valid_project(name: &str) -> bool {
    (2..=48).contains(&name.len())
        && name.as_bytes()[0].is_ascii_lowercase()
        && name.split(['-', '_']).all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

pub async fn invalidate_cache(app: &App) -> Result<(), crate::BoxError> {
    app.cache.invalidate(INVENTORY).await
}
