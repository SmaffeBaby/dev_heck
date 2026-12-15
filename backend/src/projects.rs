use std::{collections::HashSet, time::Duration};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
};
use futures_util::stream;
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::{
    App,
    inventory::{invalidate_cache, valid_project},
    remote::{Environment, Invocation, Script},
};

#[derive(Deserialize)]
pub struct Containers {
    action: String,
    scope: String,
    ids: Vec<String>,
}

fn valid_target(environment: Environment, name: &str) -> bool {
    match environment {
        Environment::Dev => valid_project(name),
        Environment::Crm => name == "magnat",
    }
}

pub async fn containers(
    State(app): State<App>,
    Path((environment, name)): Path<(Environment, String)>,
    Json(change): Json<Containers>,
) -> Result<Response, StatusCode> {
    if !valid_target(environment, &name) {
        return Err(StatusCode::NOT_FOUND);
    }
    let mut ids = HashSet::new();
    if !matches!(change.action.as_str(), "start" | "stop" | "rebuild")
        || !matches!(change.scope.as_str(), "all" | "selected")
        || (change.scope == "all" && (!change.ids.is_empty() || change.action == "rebuild"))
        || (change.scope == "selected" && !(1..=128).contains(&change.ids.len()))
        || change.ids.iter().any(|id| !digest(id) || !ids.insert(id))
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let (sender, receiver) = mpsc::channel::<Value>(24);
    tokio::spawn(async move { change_containers(app, environment, name, change, sender).await });
    let events = stream::unfold(receiver, |mut receiver| async {
        receiver
            .recv()
            .await
            .map(|event| (Event::default().json_data(event), receiver))
    });
    Ok(Sse::new(events)
        .keep_alive(
            KeepAlive::new()
                .interval(Duration::from_secs(5))
                .text("heartbeat"),
        )
        .into_response())
}

async fn change_containers(
    app: App,
    environment: Environment,
    name: String,
    change: Containers,
    sender: mpsc::Sender<Value>,
) {
    let (lines, mut receiver) = mpsc::channel::<String>(24);
    let mut arguments = vec![
        environment.as_str().into(),
        name.clone(),
        change.action.clone(),
        change.scope,
    ];
    arguments.extend(change.ids);
    let remote = &app.remote;
    let run = async move {
        remote
            .execute(
                Invocation {
                    environment,
                    file: Script::Containers,
                    args: arguments,
                    timeout: 1800,
                    pass_sudo_password: true,
                    input: None,
                },
                Some(&lines),
            )
            .await
    };
    let worker = async {
        let public_name = format!("dev-check-site.{name}");
        let publication_name = format!("dev-check-{name}");
        let mut completed = None;
        let mut rebuilt = None;
        let mut started = false;
        let mut terminal = false;
        while let Some(line) = receiver.recv().await {
            if terminal {
                continue;
            }
            let Ok(event) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            match event["type"].as_str() {
                Some("result") => {
                    started |= event["name"] == publication_name
                        && event["state"] == "running"
                        && matches!(event["outcome"].as_str(), Some("done" | "skipped"));
                    if environment == Environment::Dev
                        && change.action == "rebuild"
                        && event["name"] == public_name
                        && event["outcome"] == "done"
                        && event["state"] == "running"
                    {
                        rebuilt = Some(event);
                        continue;
                    }
                }
                Some("complete") => {
                    terminal = true;
                    completed = Some(event);
                    continue;
                }
                Some("error") => terminal = true,
                _ => {}
            }
            let _ = sender.send(event).await;
        }
        (terminal, completed, rebuilt, started)
    };
    let (result, (terminal, completed, rebuilt, started)) = tokio::join!(run, worker);
    if let Some(mut completed) = completed {
        if completed["done"].as_u64().is_some_and(|count| count > 0) {
            app.disk_metrics.request_refresh(environment);
        }
        if result.is_err() {
            let _ = sender.send(json!({"type":"error", "error":"Не удалось подтвердить адрес сайта после запуска."})).await;
        } else {
            if let Some(mut event) = rebuilt {
                let _ = sender.send(json!({"type":"checkingPublication"})).await;
                let error = match app.remote.publication("refresh", &name, 40).await {
                    Ok(0) => None,
                    Ok(3) => Some(
                        "Контейнер пересоздан. Для обновления страницы нужен обычный index.html размером до 64 КиБ.",
                    ),
                    Ok(8) => Some(
                        "Контейнер пересоздан. Выполняется другая публикация. Повторите операцию через несколько секунд.",
                    ),
                    _ => Some("Контейнер пересоздан. Не удалось обновить страницу из index.html."),
                };
                if let Some(error) = error {
                    event["outcome"] = json!("failed");
                    event["error"] = json!(error);
                    completed["done"] = json!(completed["done"].as_i64().unwrap_or_default() - 1);
                    completed["failed"] =
                        json!(completed["failed"].as_i64().unwrap_or_default() + 1);
                }
                let _ = sender.send(event).await;
            }
            let error = if environment == Environment::Dev && change.action != "stop" && started {
                sync_publication(&app, &name, &sender).await
            } else {
                None
            };
            let _ = sender
                .send(error.map_or(completed, |error| json!({"type":"error", "error":error})))
                .await;
        }
    }
    if let Err(error) = invalidate_cache(&app).await {
        tracing::warn!(%error, "container inventory cache invalidation failed");
    }
    if !terminal {
        let _ = sender.send(json!({"type":"error", "error":"Связь с сервером прервалась. Проверьте состояния контейнеров и повторите действие при необходимости."})).await;
    }
}

async fn sync_publication(
    app: &App,
    name: &str,
    sender: &mpsc::Sender<Value>,
) -> Option<&'static str> {
    let routes = app
        .remote
        .json(Environment::Crm, Script::Publish, &["routes"], 8, true)
        .await
        .ok();
    let Some(routes) = routes.as_ref().and_then(Value::as_object).filter(|routes| {
        routes.iter().all(|(name, port)| {
            valid_project(name)
                && port
                    .as_u64()
                    .is_some_and(|port| (1024..=65_535).contains(&port) && port != 8443)
        })
    }) else {
        return Some("Контейнер запущен. Не удалось проверить маршрут сайта на CRM.");
    };
    if !routes.contains_key(name) {
        return None;
    }
    let _ = sender.send(json!({"type":"checkingPublication"})).await;
    let error = "Контейнер запущен. Не удалось обновить или подтвердить адрес сайта.";
    let Ok(source) = app
        .remote
        .json(
            Environment::Dev,
            Script::Projects,
            &["publication-binding", name],
            12,
            true,
        )
        .await
    else {
        return Some(error);
    };
    let Some(port) = source["port"]
        .as_u64()
        .filter(|port| (1024..=65_535).contains(port))
    else {
        return Some(error);
    };
    let Some(digest) = source["digest"].as_str().filter(|value| digest(value)) else {
        return Some(error);
    };
    let result = app
        .remote
        .execute(
            Invocation {
                environment: Environment::Crm,
                file: Script::Publish,
                args: vec![
                    "rebind".into(),
                    name.into(),
                    port.to_string(),
                    digest.into(),
                ],
                timeout: 100,
                pass_sudo_password: true,
                input: None,
            },
            None,
        )
        .await;
    match result.map(|output| output.code) {
        Ok(0 | 10) => None,
        Ok(9) => Some(
            "Контейнер запущен и маршрут Caddy обновлён. Не удалось открыть сайт через Windows Server.",
        ),
        _ => Some(error),
    }
}

fn digest(text: &str) -> bool {
    text.len() == 64
        && text
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashChange {
    action: String,
    confirmation: String,
    selected: Vec<String>,
    release_ports: bool,
    release: Vec<String>,
}

pub async fn trash(State(app): State<App>, Json(change): Json<TrashChange>) -> Json<Value> {
    let mut released = Vec::new();
    let result = change_trash(&app, change, &mut released).await;
    Json(json!({"result": result, "releasedPorts": released}))
}

async fn change_trash(app: &App, change: TrashChange, released: &mut Vec<u64>) -> &'static str {
    let TrashChange {
        action,
        confirmation,
        selected,
        release_ports,
        release,
    } = change;
    let action = action.as_str();
    if !matches!(action, "restore" | "purge" | "empty")
        || selected.is_empty()
        || (action != "empty" && selected.len() != 1)
        || selected.iter().any(|id| trash_name(id).is_none())
    {
        return "changed";
    }
    let expected = if action == "empty" {
        "ОЧИСТИТЬ"
    } else {
        trash_name(&selected[0]).expect("validated trash name")
    };
    if action != "restore" && confirmation != expected {
        return "confirmation";
    }
    if action != "restore" && release_ports {
        if release.is_empty() || release.iter().collect::<HashSet<_>>().len() != release.len() {
            return "portChanged";
        }
        let preflight = run(
            app,
            Environment::Dev,
            Script::Trash,
            "check-release",
            &selected,
            10,
            false,
        )
        .await;
        let output = match preflight {
            Ok(ref output) if output.code == 0 => output,
            Ok(ref output) if output.code == 3 => return "changed",
            Ok(ref output) if output.code == 4 => return "mounted",
            _ => return "unavailable",
        };
        let Ok(eligible) = serde_json::from_str::<Vec<String>>(&output.output) else {
            return "unavailable";
        };
        let mut eligible = eligible.iter().map(String::as_str).collect::<HashSet<_>>();
        let mut ports = Vec::new();
        let mut routes = Vec::new();
        for entry in release {
            let Some((name, raw_port)) = entry.split_once(':') else {
                return "portChanged";
            };
            if !(1..=5).contains(&raw_port.len())
                || !raw_port.bytes().all(|byte| byte.is_ascii_digit())
            {
                return "portChanged";
            }
            let Some(port) = raw_port
                .parse::<u64>()
                .ok()
                .filter(|port| (1024..=65_535).contains(port) && *port != 8443)
            else {
                return "portChanged";
            };
            if !eligible.remove(name) || ports.contains(&port) {
                return "portChanged";
            }
            ports.push(port);
            routes.push(format!("{name}:{port}"));
        }
        match run(
            app,
            Environment::Crm,
            Script::Publish,
            "release",
            &routes,
            90,
            true,
        )
        .await
        .map(|output| output.code)
        {
            Ok(0) => {}
            Ok(5) => return "portChanged",
            _ => return "portUnavailable",
        }
        released.extend(ports);
        invalidate_after_change(app).await;
    }
    match run(
        app,
        Environment::Dev,
        Script::Trash,
        action,
        &selected,
        40,
        false,
    )
    .await
    .map(|output| output.code)
    {
        Ok(0) => {}
        Ok(3) => return "changed",
        Ok(4) => return "mounted",
        Ok(5) if action == "restore" => return "conflict",
        _ => return "unavailable",
    }
    invalidate_after_change(app).await;
    match action {
        "restore" => "restored",
        "empty" => "emptied",
        _ => "deleted",
    }
}

async fn invalidate_after_change(app: &App) {
    app.disk_metrics.request_refresh(Environment::Dev);
    if let Err(error) = invalidate_cache(app).await {
        tracing::warn!(%error, "project inventory cache invalidation failed");
    }
}

async fn run(
    app: &App,
    environment: Environment,
    file: Script,
    action: &str,
    values: &[String],
    seconds: u64,
    sudo: bool,
) -> Result<crate::remote::Output, crate::BoxError> {
    let args = std::iter::once(action.to_owned())
        .chain(values.iter().cloned())
        .collect();
    app.remote
        .execute(
            Invocation {
                environment,
                file,
                args,
                timeout: seconds,
                pass_sudo_password: sudo,
                input: None,
            },
            None,
        )
        .await
}

fn trash_name(id: &str) -> Option<&str> {
    let (name, suffix) = id.rsplit_once('-')?;
    (valid_project(name)
        && suffix.len() == 8
        && suffix
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_'))
    .then_some(name)
}

#[derive(Deserialize)]
pub struct FileInput {
    path: String,
    action: String,
    content: Option<String>,
    revision: Option<String>,
}

pub async fn files(
    State(app): State<App>,
    Path((environment, name)): Path<(Environment, String)>,
    Json(call): Json<FileInput>,
) -> Response {
    let error = |status, message| {
        (
            status,
            [(
                axum::http::header::CONTENT_TYPE,
                "text/plain; charset=utf-8",
            )],
            message,
        )
            .into_response()
    };
    if !valid_target(environment, &name) {
        return error(StatusCode::NOT_FOUND, "Проект не найден.");
    }
    let FileInput {
        path,
        action,
        content,
        revision,
    } = call;
    if path.len() > 4096
        || path.bytes().any(|byte| byte < b' ' || byte == 127)
        || !matches!(action.as_str(), "save" | "read" | "list")
    {
        return error(
            StatusCode::BAD_REQUEST,
            "Укажите допустимый путь внутри проекта.",
        );
    }
    let input = if action == "save" {
        let values = content
            .filter(|content| content.len() <= 256 * 1024)
            .zip(revision.filter(|revision| digest(revision)));
        let Some((content, revision)) = values else {
            return error(
                StatusCode::BAD_REQUEST,
                "Проверьте содержимое файла и его размер.",
            );
        };
        Some(json!({"content": content, "revision": revision}).to_string())
    } else {
        None
    };
    let write = action == "save";
    let result = app
        .remote
        .execute(
            Invocation {
                environment,
                file: Script::Files,
                args: vec![environment.as_str().into(), name, action, path],
                timeout: 10,
                pass_sudo_password: false,
                input,
            },
            None,
        )
        .await;
    if let Ok(result) = result {
        match result.code {
            0 => {
                if let Ok(value) = serde_json::from_str::<Value>(&result.output) {
                    if write {
                        app.disk_metrics.request_refresh(environment);
                    }
                    return Json(value).into_response();
                }
            }
            3 => return error(StatusCode::NOT_FOUND, "Проект или файл уже недоступен."),
            4 => return error(StatusCode::BAD_REQUEST, "Этот путь недоступен в редакторе."),
            5 => {
                return error(
                    StatusCode::FORBIDDEN,
                    "Недостаточно прав для доступа к файлу.",
                );
            }
            6 => {
                return error(
                    StatusCode::CONFLICT,
                    "Файл изменился на сервере. Скопируйте свои правки и откройте файл заново.",
                );
            }
            7 => {
                return error(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    "Редактор поддерживает текстовые файлы UTF-8 до 256 КиБ и каталоги до 1000 элементов.",
                );
            }
            _ => {}
        }
    }
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "Не удалось получить доступ к файлам проекта.",
    )
}

pub async fn create(State(app): State<App>, Path(name): Path<String>) -> Json<&'static str> {
    if !valid_project(&name) {
        return Json("invalid");
    }
    let result = match app.remote.publication("create", &name, 65).await {
        Ok(0) => {
            invalidate_after_change(&app).await;
            "created"
        }
        Ok(3) => "exists",
        Ok(5) => "addressTaken",
        _ => "unavailable",
    };
    Json(result)
}

pub async fn archive(State(app): State<App>, Path(name): Path<String>) -> Json<&'static str> {
    if !valid_project(&name) {
        return Json("notFound");
    }
    let archive = run(
        &app,
        Environment::Dev,
        Script::Projects,
        "archive",
        std::slice::from_ref(&name),
        14,
        true,
    )
    .await;
    let code = match archive.map(|output| output.code) {
        Ok(code @ (0 | 4)) => code,
        Ok(5) => return Json("active"),
        _ => return Json("unavailable"),
    };
    invalidate_after_change(&app).await;
    if let Err(error) = app.publications.forget(name.clone()).await {
        tracing::warn!(%error, "could not clear the archived project publication");
    }
    match app.remote.publication("unpublish", &name, 55).await {
        Ok(0) if code == 0 => Json("archived"),
        Ok(0) => Json("notFound"),
        _ => Json("cleanupFailed"),
    }
}
