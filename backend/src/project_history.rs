use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::{
    App, BoxError,
    cache::Entry,
    history::WINDOW,
    inventory::valid_project,
    remote::Environment,
    supabase_data::{Database, metrics_scope},
    timestamp_ms, unavailable,
};

#[derive(Clone)]
pub struct ProjectHistory(Option<Arc<Database>>);

#[derive(Serialize)]
pub struct Reading {
    pub environment: Environment,
    pub projects: Map<String, Value>,
}

impl ProjectHistory {
    pub fn from_env() -> Self {
        Self(Database::from_env().map(Arc::new))
    }

    pub fn enabled(&self) -> bool {
        self.0.is_some()
    }

    pub async fn record(
        &self,
        app: &App,
        time: i64,
        readings: Vec<Reading>,
    ) -> Result<(), BoxError> {
        if let Some(database) = &self.0 {
            database.request(app, reqwest::Method::POST, "rpc/dev_check_record_project_history")
                .json(&json!({"target_scope":metrics_scope(), "observed_at":time, "readings":readings}))
                .send().await?.error_for_status()?;
        }
        Ok(())
    }
}

pub async fn read(
    State(app): State<App>,
    Path((environment, project)): Path<(Environment, String)>,
) -> Result<Json<Value>, StatusCode> {
    if !(environment == Environment::Dev && valid_project(&project)
        || environment == Environment::Crm && project == "magnat")
    {
        return Err(StatusCode::NOT_FOUND);
    }
    let Some(database) = &app.project_history.0 else {
        return Err(StatusCode::SERVICE_UNAVAILABLE);
    };
    let now = timestamp_ms();
    let key = format!(
        "dev-check:v1:project-history:{}:{}:{project}",
        metrics_scope(),
        environment.as_str()
    );
    if let Some(entry) = app
        .cache
        .get(&key)
        .await
        .filter(|entry| now - entry.collected_at < 20_000)
    {
        return Ok(Json(entry.value));
    }
    let result = async {
        database.request(&app, reqwest::Method::POST, "rpc/dev_check_read_project_history")
            .json(&json!({"target_scope":metrics_scope(), "target_environment":environment, "target_project":project, "since":now-WINDOW}))
            .send().await?.error_for_status()?.json::<Value>().await
    }.await.map_err(unavailable)?;
    let entry = Entry {
        collected_at: now,
        value: result,
    };
    app.cache.put_entry(&key, &entry, 45).await;
    Ok(Json(entry.value))
}
