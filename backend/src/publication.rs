use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;
use tokio::{
    task::{JoinHandle, JoinSet, spawn_blocking},
    time::{MissedTickBehavior, interval},
};

use crate::{App, BoxError, dns, invalid_data, inventory, timestamp_ms, unavailable};

const COLUMNS: &str = "slug, name, phase, started_at, next_check_at, lease_until, error";
const DNS_INTERVAL: i64 = 60_000;

#[derive(Clone)]
pub struct Queue {
    path: Arc<PathBuf>,
    connection: Arc<Mutex<Option<Connection>>>,
}

struct Job {
    slug: String,
    name: String,
    lease: i64,
    status: Status,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    phase: String,
    started_at: i64,
    next_check_at: Option<i64>,
    error: Option<String>,
}

impl Job {
    fn from_row(row: &Row<'_>) -> rusqlite::Result<Self> {
        Ok(Self {
            slug: row.get(0)?,
            name: row.get(1)?,
            lease: row.get(5)?,
            status: Status {
                phase: row.get(2)?,
                started_at: row.get(3)?,
                next_check_at: row.get(4)?,
                error: row.get(6)?,
            },
        })
    }
}

impl Queue {
    pub fn new(history_path: PathBuf) -> Self {
        Self {
            path: Arc::new(history_path.with_file_name("publications.sqlite")),
            connection: Arc::default(),
        }
    }

    async fn db<T: Send + 'static>(
        &self,
        action: impl FnOnce(&mut Connection) -> rusqlite::Result<T> + Send + 'static,
    ) -> Result<T, BoxError> {
        let queue = self.clone();
        spawn_blocking(move || {
            let mut slot = queue.connection.lock().map_err(|_| invalid_data("publication database lock poisoned"))?;
            if slot.is_none() {
                if let Some(directory) = queue.path.parent().filter(|dir| !dir.as_os_str().is_empty()) {
                    std::fs::create_dir_all(directory)?;
                }
                let connection = Connection::open(queue.path.as_ref())?;
                connection.busy_timeout(Duration::from_secs(1))?;
                connection.execute_batch("CREATE TABLE IF NOT EXISTS publications (
                    slug TEXT PRIMARY KEY, name TEXT NOT NULL, phase TEXT NOT NULL,
                    started_at INTEGER NOT NULL, next_check_at INTEGER,
                    lease_until INTEGER NOT NULL DEFAULT 0, error TEXT
                ); CREATE INDEX IF NOT EXISTS publication_due ON publications(next_check_at, lease_until);")?;
                *slot = Some(connection);
            }
            Ok::<_, BoxError>(action(slot.as_mut().expect("publication database initialized"))?)
        }).await?
    }

    pub async fn forget(&self, name: String) -> Result<(), BoxError> {
        self.db(move |db| {
            db.execute(
                "DELETE FROM publications WHERE slug = ?1 AND name = ?2",
                params![slug(&name), name],
            )?;
            Ok(())
        })
        .await
    }

    async fn claim(&self) -> Result<Option<Job>, BoxError> {
        self.db(|db| {
            let now = timestamp_ms();
            db.query_row(&format!("UPDATE publications SET lease_until = ?1
                WHERE slug = (SELECT slug FROM publications WHERE next_check_at <= ?2 AND lease_until <= ?2
                ORDER BY next_check_at, slug LIMIT 1) RETURNING {COLUMNS}"),
                params![now + 120_000, now], Job::from_row).optional()
        }).await
    }

    async fn finish(
        &self,
        job: Job,
        phase: String,
        next: i64,
        error: Option<&'static str>,
    ) -> Result<(), BoxError> {
        self.db(move |db| {
            let next = (!matches!(phase.as_str(), "published" | "error")).then_some(next);
            db.execute("UPDATE publications SET phase = ?1, next_check_at = ?2, lease_until = 0, error = ?3
                WHERE slug = ?4 AND lease_until = ?5 AND started_at = ?6",
                params![phase, next, error, job.slug, job.lease, job.status.started_at])?;
            Ok(())
        }).await
    }

    pub fn spawn(&self, app: App) -> JoinHandle<()> {
        let queue = self.clone();
        tokio::spawn(async move {
            let mut tasks = JoinSet::new();
            let mut ticker = interval(Duration::from_secs(2));
            ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        while tasks.len() < 3 {
                            match queue.claim().await {
                                Ok(Some(job)) => {
                                    let (queue, app) = (queue.clone(), app.clone());
                                    tasks.spawn(async move {
                                        if let Err(error) = advance(&queue, &app, job).await {
                                            tracing::warn!(%error, "publication status update failed");
                                        }
                                    });
                                }
                                Ok(None) => break,
                                Err(error) => { tracing::warn!(%error, "publication queue unavailable"); break; }
                            }
                        }
                    }
                    result = tasks.join_next(), if !tasks.is_empty() => {
                        if let Some(Err(error)) = result { tracing::warn!(%error, "publication task failed"); }
                    }
                }
            }
        })
    }
}

fn find(connection: &Connection, name: &str) -> rusqlite::Result<Option<Job>> {
    connection
        .query_row(
            &format!("SELECT {COLUMNS} FROM publications WHERE slug = ?1 AND name = ?2"),
            params![slug(name), name],
            Job::from_row,
        )
        .optional()
}

fn slug(name: &str) -> String {
    name.replace('_', "-")
}

fn supported(name: &str) -> Result<(), StatusCode> {
    if !inventory::valid_project(name) {
        return Err(StatusCode::NOT_FOUND);
    }
    if matches!(name, "dev-check" | "photobank" | "spief_connect") {
        return Err(StatusCode::CONFLICT);
    }
    Ok(())
}

pub async fn read(
    State(app): State<App>,
    Path(name): Path<String>,
) -> Result<Json<Option<Status>>, StatusCode> {
    supported(&name)?;
    app.publications
        .db(move |db| Ok(find(db, &name)?.map(|job| job.status)))
        .await
        .map(Json)
        .map_err(unavailable)
}

pub async fn enqueue(
    State(app): State<App>,
    Path(name): Path<String>,
) -> Result<Json<Option<Status>>, StatusCode> {
    supported(&name)?;
    app.publications
        .db(move |db| {
            let transaction =
                db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            let now = timestamp_ms();
            transaction.execute(
                "INSERT INTO publications (slug, name, phase, started_at, next_check_at)
            VALUES (?1, ?2, 'preparing', ?3, ?3) ON CONFLICT(slug) DO UPDATE SET
            name = excluded.name, phase = excluded.phase, started_at = excluded.started_at,
            next_check_at = excluded.next_check_at, lease_until = 0, error = NULL
            WHERE publications.phase IN ('published', 'error')",
                params![slug(&name), name, now],
            )?;
            let result = find(&transaction, &name)?.map(|job| job.status);
            transaction.commit()?;
            Ok(result)
        })
        .await
        .map(Json)
        .map_err(unavailable)
}

async fn advance(queue: &Queue, app: &App, job: Job) -> Result<(), BoxError> {
    let (phase, next, error) = next_phase(app, &job).await;
    queue.finish(job, phase, next, error).await
}

async fn next_phase(app: &App, job: &Job) -> (String, i64, Option<&'static str>) {
    let host = format!("{}.app.devcheck.ru", job.slug);
    let started = timestamp_ms();
    let retry = started + DNS_INTERVAL;
    let phase = job.status.phase.as_str();
    let current = || (phase.to_owned(), retry, None);
    let next = |phase: &str, time| (phase.to_owned(), time, None);
    let fail = |error| ("error".to_owned(), started, Some(error));
    let run = |operation, seconds| app.remote.publication(operation, &job.name, seconds);
    let error = |code, fallback| match code {
        3 => "В каталоге проекта нужен обычный файл index.html размером до 64 КиБ.",
        5 => "Этот адрес уже назначен другому проекту.",
        6 => "Сервер публикации не смог подтвердить состояние сайта. Повторите публикацию.",
        _ => fallback,
    };
    if matches!(phase, "preparing" | "dns") {
        match run("prepare", 12).await {
            Ok(0) => {}
            Ok(8) => return current(),
            Ok(code) => return fail(error(code, "Не удалось подготовить публикацию проекта.")),
            Err(_) if phase == "preparing" => {
                return fail("Сервер публикации недоступен. Повторите попытку.");
            }
            Err(_) => return current(),
        }
        if phase == "preparing" {
            return match dns::ensure_publication(app, &host).await {
                Ok(()) => next("dns", timestamp_ms()),
                Err(error) => fail(error),
            };
        }
        return if dns::ready_for_publication(app, &host).await {
            next("publishing", timestamp_ms())
        } else {
            current()
        };
    }
    let result = match phase {
        "publishing" => run("publish", 82).await,
        "https" => run("verify", 12).await,
        _ => return fail("Не удалось подтвердить публикацию проекта."),
    };
    match result {
        Ok(0) => {
            app.disk_metrics
                .request_refresh(crate::remote::Environment::Dev);
            if let Err(error) = inventory::invalidate_cache(app).await {
                tracing::warn!(%error, "publication inventory cache invalidation failed");
            }
            next("published", timestamp_ms())
        }
        Ok(4) => next("dns", retry),
        Ok(7) => next("https", timestamp_ms() + DNS_INTERVAL),
        Ok(8) | Err(_) => current(),
        Ok(code) => fail(error(code, "Не удалось подтвердить публикацию проекта.")),
    }
}
