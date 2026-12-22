use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use axum::{Extension, Json, extract::State, http::StatusCode};
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::{
    fs,
    io::AsyncWriteExt,
    sync::OnceCell,
    task::JoinHandle,
    time::{MissedTickBehavior, interval},
};

use crate::{
    App, BoxError,
    project_history::Reading,
    remote::{Environment, Script},
    supabase_data::{Database, metrics_scope},
    timestamp_ms, unavailable,
};

const SAMPLE_INTERVAL: i64 = 60_000;
pub const WINDOW: i64 = 24 * 60 * 60_000;
const MAX_SAMPLES: usize = ((WINDOW / SAMPLE_INTERVAL + 1) as usize) * Environment::ALL.len();

#[derive(Clone)]
pub struct History {
    legacy_path: Arc<PathBuf>,
    database: Option<Arc<Database>>,
    imported: Arc<OnceCell<()>>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sample {
    id: Environment,
    time: i64,
    cpu_percent: Option<f64>,
    ram_percent: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    container_load: Option<serde_json::Value>,
}

impl History {
    pub fn new(path: PathBuf) -> Self {
        Self {
            legacy_path: Arc::new(path),
            database: Database::from_env().map(Arc::new),
            imported: Arc::new(OnceCell::new()),
        }
    }

    pub fn spawn(&self, app: App) -> JoinHandle<()> {
        let history = self.clone();
        tokio::spawn(async move {
            let mut ticks = interval(Duration::from_millis(SAMPLE_INTERVAL as u64));
            ticks.set_missed_tick_behavior(MissedTickBehavior::Skip);
            loop {
                ticks.tick().await;
                if let Err(error) = history.collect(&app).await {
                    tracing::warn!(%error, "machine history collection failed");
                }
            }
        })
    }

    async fn read_legacy(&self, now: i64) -> Result<Vec<Sample>, BoxError> {
        let mut history: Vec<Sample> = match fs::read(self.legacy_path.as_ref()).await {
            Ok(bytes) if bytes.is_empty() => {
                tracing::warn!("empty machine history file; collecting new samples");
                return Ok(Vec::new());
            }
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error.into()),
        };
        history.retain(|sample| sample.time >= now - WINDOW);
        history.drain(..history.len().saturating_sub(MAX_SAMPLES));
        Ok(history)
    }

    async fn record(
        app: &App,
        database: &Database,
        now: i64,
        samples: &[Sample],
    ) -> Result<(), BoxError> {
        database
            .request(
                app,
                reqwest::Method::POST,
                "rpc/dev_check_record_machine_history",
            )
            .json(&json!({
                "target_scope": metrics_scope(),
                "observed_at": now,
                "readings": samples,
            }))
            .send()
            .await?
            .error_for_status()?;
        Ok(())
    }

    async fn import_legacy(&self, app: &App, database: &Database) -> Result<(), BoxError> {
        self.imported
            .get_or_try_init(|| async {
                let now = timestamp_ms();
                let samples = match self.read_legacy(now).await {
                    Ok(samples) => samples,
                    Err(error) if error.downcast_ref::<serde_json::Error>().is_some() => {
                        tracing::warn!(%error, "invalid legacy machine history file preserved");
                        Vec::new()
                    }
                    Err(error) => return Err(error),
                };
                for batch in samples.chunks(200) {
                    Self::record(app, database, now, batch).await?;
                }
                if !samples.is_empty() {
                    tracing::info!(
                        count = samples.len(),
                        scope = metrics_scope(),
                        "legacy machine history imported"
                    );
                }
                Ok(())
            })
            .await?;
        Ok(())
    }

    async fn read(&self, app: &App, now: i64) -> Result<Vec<Sample>, BoxError> {
        let Some(database) = &self.database else {
            return self.read_legacy(now).await;
        };
        self.import_legacy(app, database).await?;
        Ok(database
            .request(
                app,
                reqwest::Method::POST,
                "rpc/dev_check_read_machine_history",
            )
            .json(&json!({"target_scope": metrics_scope(), "since": now - WINDOW}))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?)
    }

    async fn latest(&self, app: &App, now: i64) -> Result<Option<i64>, BoxError> {
        let Some(database) = &self.database else {
            return Ok(self
                .read_legacy(now)
                .await?
                .last()
                .map(|sample| sample.time));
        };
        self.import_legacy(app, database).await?;
        #[derive(Deserialize)]
        struct Latest {
            sampled_at: i64,
        }
        let rows: Vec<Latest> = database
            .request(app, reqwest::Method::GET, "dev_check_machine_history")
            .query(&[
                ("select", "sampled_at"),
                ("scope", &format!("eq.{}", metrics_scope())),
                ("order", "sampled_at.desc"),
                ("limit", "1"),
            ])
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        Ok(rows.first().map(|row| row.sampled_at))
    }

    async fn collect(&self, app: &App) -> Result<(), BoxError> {
        let now = timestamp_ms();
        let is_recent =
            |latest: Option<i64>| latest.is_some_and(|time| now - time < SAMPLE_INTERVAL * 9 / 10);
        if is_recent(self.latest(app, now).await?) {
            return Ok(());
        }
        let samples = join_all(Environment::ALL.map(|id| sample(app, id, now))).await;
        let (samples, projects): (Vec<_>, Vec<_>) = samples.into_iter().unzip();
        if let Err(error) = app
            .project_history
            .record(app, now, projects.into_iter().flatten().collect())
            .await
        {
            tracing::warn!(%error, "project history collection could not be saved");
        }
        if is_recent(self.latest(app, now).await?) {
            return Ok(());
        }
        if let Some(database) = &self.database {
            return Self::record(app, database, now, &samples).await;
        }
        self.write_legacy(now, samples).await
    }

    async fn write_legacy(&self, now: i64, samples: Vec<Sample>) -> Result<(), BoxError> {
        let mut history = self.read_legacy(now).await?;
        history.extend(samples);
        let bytes = serde_json::to_vec(&history[history.len().saturating_sub(MAX_SAMPLES)..])?;
        let path = self.legacy_path.as_ref();
        let parent = path
            .parent()
            .filter(|dir| !dir.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        fs::create_dir_all(parent).await?;
        let mut temp = path.as_os_str().to_os_string();
        temp.push(format!(".{}.{now}.tmp", std::process::id()));
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        options.mode(0o600);
        let mut file = options.open(&temp).await?;
        let result = async {
            file.write_all(&bytes).await?;
            file.flush().await?;
            file.sync_all().await?;
            if file.metadata().await?.len() != bytes.len() as u64 {
                return Err(std::io::Error::new(
                    ErrorKind::WriteZero,
                    "incomplete machine history write",
                ));
            }
            fs::rename(&temp, path).await
        }
        .await;
        if result.is_err() {
            let _ = fs::remove_file(&temp).await;
        }
        Ok(result?)
    }
}

async fn sample(app: &App, id: Environment, time: i64) -> (Sample, Option<Reading>) {
    let agent = app.metrics_agents.read(app, id).await;
    let mut values = if let Some(snapshot) = agent
        .as_ref()
        .filter(|snapshot| snapshot.project_load.is_some() && snapshot.container_load.is_some())
    {
        serde_json::to_value(snapshot).unwrap_or_default()
    } else {
        match app
            .remote
            .json(id, Script::Inventory, &[id.as_str(), "history"], 33, true)
            .await
        {
            Ok(values) => values,
            Err(error) => {
                tracing::debug!(%error, host=id.as_str(), "project load collection failed");
                if agent.is_some() {
                    json!({})
                } else {
                    app.remote
                        .json(id, Script::Metrics, &[], 5, false)
                        .await
                        .unwrap_or_default()
                }
            }
        }
    };
    if let Some(snapshot) = agent {
        values["memory"] = json!(snapshot.memory);
        values["cpuPercent"] = json!(snapshot.cpu_percent);
    }
    let projects = values["projectLoad"]
        .as_object()
        .cloned()
        .map(|projects| Reading {
            environment: id,
            projects,
        });
    let total = values["memory"]["totalBytes"]
        .as_f64()
        .filter(|total| *total > 0.0);
    let used = values["memory"]["usedBytes"].as_f64();
    (
        Sample {
            id,
            time,
            cpu_percent: values["cpuPercent"].as_f64(),
            ram_percent: used
                .zip(total)
                .map(|(used, total)| (100.0 * used / total).clamp(0.0, 100.0)),
            container_load: values
                .get("containerLoad")
                .filter(|value| value.is_object())
                .cloned(),
        },
        projects,
    )
}

pub async fn read(
    State(app): State<App>,
    Extension(history): Extension<History>,
) -> Result<Json<Vec<Sample>>, StatusCode> {
    history
        .read(&app, timestamp_ms())
        .await
        .map(Json)
        .map_err(unavailable)
}
