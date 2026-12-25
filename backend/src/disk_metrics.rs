use std::{collections::BTreeMap, sync::Arc, time::Duration};

use axum::{Json, extract::State, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::{
    sync::{Notify, RwLock},
    task::JoinHandle,
    time::{Instant, sleep_until},
};

use crate::{
    App, BoxError,
    cache::Entry,
    remote::{Environment, Script},
    supabase_data::{Database, metrics_scope},
    timestamp_ms,
};

const PROJECT_PERIOD: Duration = Duration::from_secs(5 * 60);
const STORAGE_PERIOD: Duration = Duration::from_secs(15 * 60);
const CHANGE_DELAY: Duration = Duration::from_secs(5);
const MIN_PROJECT_PERIOD: Duration = Duration::from_secs(60);
const CACHE_TTL: u64 = 24 * 60 * 60;

#[derive(Clone)]
pub struct DiskMetrics {
    hosts: Arc<[Host; 2]>,
    database: Option<Arc<Database>>,
    scope: &'static str,
}

#[derive(Default)]
struct Host {
    projects: RwLock<ProjectDisks>,
    storage: RwLock<Map<String, Value>>,
    refresh: Notify,
    refresh_storage: Notify,
}

type ProjectDisks = BTreeMap<String, ProjectDisk>;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProjectDisk {
    directory: Option<Directory>,
    container_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    container_images: Vec<DiskImage>,
}

#[derive(Deserialize, Serialize)]
struct DiskImage {
    name: String,
    bytes: u64,
}

#[derive(Deserialize, Serialize)]
struct Directory {
    bytes: u64,
    partial: bool,
    components: BTreeMap<String, u64>,
}

impl DiskMetrics {
    pub fn from_env() -> Self {
        Self {
            hosts: Arc::default(),
            database: Database::from_env().map(Arc::new),
            scope: metrics_scope(),
        }
    }

    fn host(&self, environment: Environment) -> &Host {
        match environment {
            Environment::Dev => &self.hosts[0],
            Environment::Crm => &self.hosts[1],
        }
    }

    pub fn request_refresh(&self, environment: Environment) {
        self.host(environment).refresh.notify_one();
    }

    pub fn spawn(app: &App) -> [JoinHandle<()>; 2] {
        Environment::ALL.map(|environment| {
            let app = app.clone();
            tokio::spawn(async move { collect(&app, environment).await })
        })
    }

    pub async fn overlay(&self, mut inventory: Value) -> Value {
        if let Some(hosts) = inventory["hosts"].as_array_mut() {
            for host in hosts {
                let environment = match host["id"].as_str() {
                    Some("dev") => Environment::Dev,
                    Some("crm") => Environment::Crm,
                    _ => continue,
                };
                if let Some(projects) = host["projects"].as_array_mut() {
                    let sizes = self.host(environment).projects.read().await;
                    for project in projects.iter_mut().filter(|project| project.is_object()) {
                        let disk = project["path"].as_str().and_then(|path| sizes.get(path));
                        let directory = disk.and_then(|disk| disk.directory.as_ref());
                        project["diskBytes"] = json!(directory.map(|directory| directory.bytes));
                        project["diskPartial"] =
                            json!(directory.is_some_and(|directory| directory.partial));
                        project["containerDiskBytes"] =
                            json!(disk.and_then(|disk| disk.container_bytes));
                        project["containerDiskImages"] =
                            json!(disk.map(|disk| &disk.container_images));
                        // Only expose immediate folder names, never absolute host paths.
                        if let Some(directory) = directory {
                            let parts = directory
                                .components
                                .iter()
                                .filter_map(|(path, size)| {
                                    let name = std::path::Path::new(path).file_name()?.to_str()?;
                                    Some(json!({"name": name, "bytes": size}))
                                })
                                .collect::<Vec<_>>();
                            project["diskDirectories"] = json!(parts);
                        }
                        if let Some(components) = project["components"].as_array_mut() {
                            for component in components
                                .iter_mut()
                                .filter(|component| component.is_object())
                            {
                                let size = component["path"]
                                    .as_str()
                                    .and_then(|path| directory?.components.get(path));
                                component["diskBytes"] = json!(size);
                            }
                        }
                    }
                }
            }
        }
        inventory
    }
}

pub async fn storage(State(app): State<App>) -> Json<Value> {
    let (dev, crm) = tokio::join!(
        app.disk_metrics.hosts[0].storage.read(),
        app.disk_metrics.hosts[1].storage.read()
    );
    Json(json!({"dev": &*dev, "crm": &*crm}))
}

#[derive(Deserialize)]
pub struct BackupSelection {
    environment: Environment,
    ids: Vec<String>,
}

pub async fn delete_backups(
    State(app): State<App>,
    Json(BackupSelection { environment, ids }): Json<BackupSelection>,
) -> Result<Json<Value>, StatusCode> {
    let host = app.disk_metrics.host(environment);
    if !(1..=200).contains(&ids.len())
        || ids
            .iter()
            .any(|id| id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()))
        || ids.iter().collect::<std::collections::BTreeSet<_>>().len() != ids.len()
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    {
        let storage = host.storage.read().await;
        let known = storage
            .values()
            .filter(|volume| volume["partial"] == false)
            .filter_map(|volume| volume["backups"].as_array())
            .flatten()
            .filter_map(|entry| entry["deleteId"].as_str())
            .collect::<std::collections::BTreeSet<_>>();
        if ids.iter().any(|id| !known.contains(id.as_str())) {
            return Ok(Json(json!({ "error": "changed" })));
        }
    }

    let result = app
        .remote
        .json(
            environment,
            Script::Inventory,
            &[environment.as_str(), "delete-backups", &ids.join(",")],
            90,
            true,
        )
        .await;
    // The host invalidates its disk scan under the scan lock, even on partial failure.
    host.refresh_storage.notify_one();
    let results = result.map_err(|_| crate::unavailable("backup removal unavailable"))?;
    let mut storage = host.storage.write().await;
    for volume in storage.values_mut() {
        let Some(backups) = volume.get_mut("backups").and_then(Value::as_array_mut) else {
            continue;
        };
        let before = backups.len();
        backups.retain(|entry| {
            !entry["deleteId"]
                .as_str()
                .is_some_and(|id| ids.iter().any(|key| key == id) && results[id] == "deleted")
        });
        let removed = before - backups.len();
        if removed > 0 {
            volume["backupCount"] = json!(
                volume["backupCount"]
                    .as_u64()
                    .unwrap_or_default()
                    .saturating_sub(removed as u64)
            );
        }
    }
    Ok(Json(results))
}

struct Snapshot<'a> {
    app: &'a App,
    kind: &'static str,
    environment: Environment,
    persisted: Option<Value>,
}

impl Snapshot<'_> {
    fn key(&self) -> String {
        format!(
            "dev-check:v2:disk-metrics:{}:{}:{}",
            self.app.disk_metrics.scope,
            self.kind,
            self.environment.as_str()
        )
    }

    async fn restore(&mut self) -> Option<Value> {
        let cache_key = self.key();
        let cached = self.app.cache.get(&cache_key);
        let stored = async {
            let database = self.app.disk_metrics.database.as_ref()?;
            let request = database
                .request(self.app, reqwest::Method::GET, "dev_check_disk_metrics")
                .query(&[
                    ("select", "value,collected_at"),
                    ("scope", &format!("eq.{}", self.app.disk_metrics.scope)),
                    ("kind", &format!("eq.{}", self.kind)),
                    ("environment", &format!("eq.{}", self.environment.as_str())),
                ]);
            match async {
                request
                    .send()
                    .await?
                    .error_for_status()?
                    .json::<Vec<Entry>>()
                    .await
            }
            .await
            {
                Ok(mut entries) => entries.pop(),
                Err(error) => {
                    tracing::warn!(%error, kind = self.kind, "could not read disk snapshot from Supabase");
                    None
                }
            }
        };
        let (stored, cached) = tokio::join!(stored, cached);
        self.persisted = stored.as_ref().map(|entry| entry.value.clone());
        let latest = match (stored, cached) {
            (Some(stored), Some(cached)) if cached.collected_at > stored.collected_at => cached,
            (Some(stored), _) => stored,
            (None, cached) => cached?,
        };
        Some(latest.value)
    }

    async fn publish(&mut self, value: &Value, collected_at: i64, changed: bool) {
        if let Some(database) = &self.app.disk_metrics.database
            && self.persisted.as_ref() != Some(value)
        {
            let request = database.request(self.app, reqwest::Method::POST, "rpc/dev_check_save_disk_metrics")
                .json(&json!({"target_scope": self.app.disk_metrics.scope, "target_kind": self.kind,
                    "target_environment": self.environment, "sample": value, "observed_at": collected_at}));
            match async {
                request
                    .send()
                    .await?
                    .error_for_status()?
                    .json::<Value>()
                    .await
            }
            .await
            {
                Ok(saved) => self.persisted = Some(saved),
                Err(error) => {
                    tracing::warn!(%error, kind = self.kind, "could not save disk snapshot to Supabase")
                }
            }
        }
        if changed {
            self.app
                .cache
                .put_entry(
                    &self.key(),
                    &Entry {
                        collected_at,
                        value: value.clone(),
                    },
                    CACHE_TTL,
                )
                .await;
        }
    }
}

async fn collect(app: &App, environment: Environment) {
    let host = app.disk_metrics.host(environment);
    let mut projects = Snapshot {
        app,
        kind: "projects",
        environment,
        persisted: None,
    };
    let mut storage = Snapshot {
        app,
        kind: "storage",
        environment,
        persisted: None,
    };
    let (saved_projects, saved_storage) = tokio::join!(projects.restore(), storage.restore());
    *host.projects.write().await = saved_projects
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default();
    *host.storage.write().await = saved_storage
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default();

    let mut next_project = Instant::now();
    let mut next_storage = next_project + CHANGE_DELAY;
    let mut last_project = next_project;
    let mut refresh_projects = false;
    loop {
        tokio::select! {
            biased;
            _ = host.refresh_storage.notified() => {
                next_storage = Instant::now();
            }
            _ = host.refresh.notified() => {
                refresh_projects = true;
                next_project = next_project.min((last_project + MIN_PROJECT_PERIOD).max(Instant::now() + CHANGE_DELAY));
            }
            _ = sleep_until(next_project) => {
                last_project = Instant::now();
                if let Err(error) = collect_projects(app, environment, &mut projects, refresh_projects).await {
                    tracing::debug!(%error, host = environment.as_str(), "project disk measurements unavailable");
                }
                refresh_projects = false;
                next_project = Instant::now() + PROJECT_PERIOD;
            }
            _ = sleep_until(next_storage) => {
                if let Err(error) = collect_storage(app, environment, &mut storage).await {
                    tracing::debug!(%error, host = environment.as_str(), "volume measurements unavailable");
                }
                next_storage = Instant::now() + STORAGE_PERIOD;
            }
        }
    }
}

async fn collect_projects(
    app: &App,
    environment: Environment,
    snapshot: &mut Snapshot<'_>,
    refresh: bool,
) -> Result<(), BoxError> {
    let collected_at = timestamp_ms();
    let mut args = vec![environment.as_str(), "project-disks"];
    if refresh {
        args.push("refresh");
    }
    let raw = app
        .remote
        .json(environment, Script::Inventory, &args, 360, true)
        .await?;
    let incoming = serde_json::from_value(raw)?;
    let (value, changed) = {
        let mut current = app.disk_metrics.host(environment).projects.write().await;
        let previous = serde_json::to_value(&*current)?;
        merge_projects(&mut current, incoming);
        let value = serde_json::to_value(&*current)?;
        let changed = value != previous;
        (value, changed)
    };
    snapshot.publish(&value, collected_at, changed).await;
    Ok(())
}

fn merge_projects(current: &mut ProjectDisks, mut incoming: ProjectDisks) {
    for (path, new) in &mut incoming {
        if let Some(old) = current.get_mut(path) {
            if new.directory.is_none()
                || (new.directory.as_ref().is_some_and(|size| size.partial)
                    && old.directory.as_ref().is_some_and(|size| !size.partial))
            {
                new.directory = old.directory.take();
            }
            if new.container_bytes.is_none() {
                new.container_bytes = old.container_bytes;
                new.container_images = std::mem::take(&mut old.container_images);
            }
        }
    }
    *current = incoming;
}

async fn collect_storage(
    app: &App,
    environment: Environment,
    snapshot: &mut Snapshot<'_>,
) -> Result<(), BoxError> {
    let collected_at = timestamp_ms();
    let Some(mut incoming) = app
        .remote
        .json(
            environment,
            Script::Inventory,
            &[environment.as_str(), "storage"],
            360,
            true,
        )
        .await?
        .as_object()
        .filter(|volumes| !volumes.is_empty())
        .cloned()
    else {
        return Ok(());
    };
    let (value, changed) = {
        let mut current = app.disk_metrics.host(environment).storage.write().await;
        for (path, new) in &mut incoming {
            if let Some(old) = current.get(path).filter(|old| !old.is_null())
                && (new.is_null() || (new["partial"] == true && old["partial"] == false))
            {
                *new = old.clone();
            }
        }
        let changed = *current != incoming;
        let value = Value::Object(incoming.clone());
        *current = incoming;
        (value, changed)
    };
    snapshot.publish(&value, collected_at, changed).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_last_complete_measurement_and_accepts_a_known_zero() {
        let mut previous = serde_json::from_value(json!({
            "/project": {"directory": {"bytes": 120, "partial": false, "components": {"/project/api": 40}}, "containerBytes": 900},
            "/removed": {"directory": null, "containerBytes": 120}
        })).unwrap();
        let next = serde_json::from_value(json!({
            "/project": {"directory": {"bytes": 10, "partial": true, "components": {}}, "containerBytes": 0},
            "/replacement": {"directory": null, "containerBytes": null}
        })).unwrap();
        merge_projects(&mut previous, next);
        assert_eq!(
            json!(previous),
            json!({
                "/project": {"directory": {"bytes": 120, "partial": false, "components": {"/project/api": 40}}, "containerBytes": 0},
                "/replacement": {"directory": null, "containerBytes": null}
            })
        );
    }

    #[test]
    fn independent_measurements_survive_failures_and_accept_complete_updates() {
        let mut previous = serde_json::from_value(json!({
            "/project": {"directory": {"bytes": 55, "partial": true, "components": {}}, "containerBytes": 900}
        })).unwrap();
        let next = serde_json::from_value(json!({
            "/project": {"directory": {"bytes": 120, "partial": false, "components": {}}, "containerBytes": null}
        })).unwrap();
        merge_projects(&mut previous, next);
        assert_eq!(
            json!(previous),
            json!({
                "/project": {"directory": {"bytes": 120, "partial": false, "components": {}}, "containerBytes": 900}
            })
        );
    }
}
