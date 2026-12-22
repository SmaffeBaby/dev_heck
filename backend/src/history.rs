use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use axum::{Extension, Json, http::StatusCode};
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use tokio::{
    fs,
    io::AsyncWriteExt,
    task::JoinHandle,
    time::{MissedTickBehavior, interval},
};

use crate::{
    App, BoxError,
    project_history::Reading,
    remote::{Environment, Remote, Script},
    timestamp_ms, unavailable,
};

const SAMPLE_INTERVAL: i64 = 60_000;
pub const WINDOW: i64 = 24 * 60 * 60_000;
const MAX_SAMPLES: usize = ((WINDOW / SAMPLE_INTERVAL + 1) as usize) * Environment::ALL.len();

#[derive(Clone)]
pub struct History(Arc<PathBuf>);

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
        Self(Arc::new(path))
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

    async fn read(&self, now: i64) -> Result<Vec<Sample>, BoxError> {
        let mut history: Vec<Sample> = match fs::read(self.0.as_ref()).await {
            Ok(bytes) => serde_json::from_slice(&bytes)?,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error.into()),
        };
        history.retain(|sample| sample.time >= now - WINDOW);
        history.drain(..history.len().saturating_sub(MAX_SAMPLES));
        Ok(history)
    }

    async fn collect(&self, app: &App) -> Result<(), BoxError> {
        let now = timestamp_ms();
        let is_recent = |history: &[Sample]| {
            history
                .last()
                .is_some_and(|sample| now - sample.time < SAMPLE_INTERVAL * 9 / 10)
        };
        if is_recent(&self.read(now).await?) {
            return Ok(());
        }
        let samples = join_all(Environment::ALL.map(|id| sample(&app.remote, id, now))).await;
        let (samples, projects): (Vec<_>, Vec<_>) = samples.into_iter().unzip();
        if let Err(error) = app
            .project_history
            .record(app, now, projects.into_iter().flatten().collect())
            .await
        {
            tracing::warn!(%error, "project history collection could not be saved");
        }
        let mut history = self.read(now).await?;
        if is_recent(&history) {
            return Ok(());
        }
        history.extend(samples);
        let bytes = serde_json::to_vec(&history[history.len().saturating_sub(MAX_SAMPLES)..])?;
        let path = self.0.as_ref();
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
            file.sync_all().await?;
            fs::rename(&temp, path).await
        }
        .await;
        if result.is_err() {
            let _ = fs::remove_file(&temp).await;
        }
        Ok(result?)
    }
}

async fn sample(remote: &Remote, id: Environment, time: i64) -> (Sample, Option<Reading>) {
    let combined = match remote
        .json(id, Script::Inventory, &[id.as_str(), "history"], 33, true)
        .await
    {
        Ok(values) => Some(values),
        Err(error) => {
            tracing::debug!(%error, host=id.as_str(), "project load collection failed");
            None
        }
    };
    let values = match combined {
        Some(values) => values,
        None => remote
            .json(id, Script::Metrics, &[], 5, false)
            .await
            .unwrap_or_default(),
    };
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

pub async fn read(Extension(history): Extension<History>) -> Result<Json<Vec<Sample>>, StatusCode> {
    history
        .read(timestamp_ms())
        .await
        .map(Json)
        .map_err(unavailable)
}
