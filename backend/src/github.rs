use std::time::Duration;

use axum::{Json, extract::State, http::StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{App, cache::Entry, setting, timestamp_ms};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Repository {
    owner: String,
    name: String,
    use_token: bool,
    account_token: Option<String>,
    branch: Option<String>,
}

struct Response {
    status: u16,
    limited: bool,
    sso_required: bool,
    next_page: bool,
    data: Option<Value>,
}

pub async fn read(
    State(app): State<App>,
    Json(repo): Json<Repository>,
) -> Result<Json<Value>, StatusCode> {
    let slug_chars = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'-';
    if !(1..=39).contains(&repo.owner.len())
        || !repo.owner.as_bytes()[0].is_ascii_alphanumeric()
        || !repo.owner.bytes().all(slug_chars)
        || !(1..=100).contains(&repo.name.len())
        || matches!(repo.name.as_str(), "." | "..")
        || !repo
            .name
            .bytes()
            .all(|byte| slug_chars(byte) || matches!(byte, b'_' | b'.'))
        || repo.branch.as_ref().is_some_and(|branch| {
            branch.is_empty()
                || branch.encode_utf16().count() > 255
                || branch.bytes().any(|b| b <= b' ' || b == 127)
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    if let Some(token) = repo
        .account_token
        .as_deref()
        .filter(|token| !token.is_empty())
    {
        return Ok(Json(fetch_repository(&app, &repo, Some(token), true).await));
    }
    let token = repo
        .use_token
        .then(|| setting("GITHUB_READ_TOKEN"))
        .flatten()
        .map(|token| token.trim().to_owned())
        .filter(|token| !token.is_empty());
    let scope = json!([
        repo.owner.to_ascii_lowercase(),
        repo.name.to_ascii_lowercase(),
        token,
        repo.branch
    ]);
    let key = format!(
        "dev-check:v1:github:{}",
        openssl::sha::sha256(scope.to_string().as_bytes())
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    );
    if let Some(mut entry) = app.cache.get(&key).await {
        entry.value["owner"] = json!(repo.owner);
        entry.value["name"] = json!(repo.name);
        return Ok(Json(entry.value));
    }
    let value = fetch_repository(&app, &repo, token.as_deref(), false).await;
    let ttl = if value["state"] == "unavailable" {
        30
    } else {
        300
    };
    let entry = Entry {
        collected_at: timestamp_ms(),
        value,
    };
    app.cache.put_entry(&key, &entry, ttl).await;
    Ok(Json(entry.value))
}

async fn request(
    app: &App,
    path: &str,
    token: Option<&str>,
    params: &[(&str, &str)],
) -> Option<Response> {
    let mut request = app
        .http
        .get(format!("https://api.github.com{path}"))
        .header("accept", "application/vnd.github+json")
        .header("x-github-api-version", "2022-11-28")
        .header("user-agent", "dev-check")
        .query(params)
        .timeout(Duration::from_secs(6));
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    let response = request.send().await.ok()?;
    let headers = response.headers();
    let header = |name| {
        headers
            .get(name)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
    };
    let status = response.status().as_u16();
    let limited = status == 429
        || (status == 403
            && (header("x-ratelimit-remaining") == "0" || headers.contains_key("retry-after")));
    let sso_required = header("x-github-sso").contains("required");
    let next_page = header("link").contains("rel=\"next\"");
    let data = if response.status().is_success() && status != 204 {
        Some(response.json().await.ok()?)
    } else {
        None
    };
    Some(Response {
        status,
        limited,
        sso_required,
        next_page,
        data,
    })
}

async fn branches(app: &App, path: &str, token: Option<&str>) -> Option<Vec<Value>> {
    let mut branches = Vec::new();
    for page in 1..=10 {
        let response = request(
            app,
            path,
            token,
            &[("per_page", "100"), ("page", &page.to_string())],
        )
        .await;
        let Some((response, list)) = response
            .as_ref()
            .and_then(|res| Some((res, res.data.as_ref()?.as_array()?)))
        else {
            return (page > 1).then_some(branches);
        };
        branches.extend(list.iter().map(|branch| branch["name"].clone()));
        if !response.next_page {
            break;
        }
    }
    Some(branches)
}

async fn installation_issue(app: &App, repo: &Repository, token: &str) -> Option<&'static str> {
    let mut installation = None;
    for page in 1..=5 {
        let result = request(
            app,
            "/user/installations",
            Some(token),
            &[("per_page", "100"), ("page", &page.to_string())],
        )
        .await?;
        let Some(data) = result.data else {
            return result.sso_required.then_some("organization-policy");
        };
        installation = data["installations"]
            .as_array()?
            .iter()
            .find(|item| {
                item["account"]["login"]
                    .as_str()
                    .is_some_and(|login| login.eq_ignore_ascii_case(&repo.owner))
            })
            .cloned();
        if installation.is_some() {
            break;
        }
        if !result.next_page {
            return Some("installation-missing");
        }
    }
    let installation = installation?;
    let id = installation["id"].as_u64()?;
    if !installation["suspended_at"].is_null() {
        return Some("installation-suspended");
    }
    let full_name = format!("{}/{}", repo.owner, repo.name);
    let path = format!("/user/installations/{id}/repositories");
    for page in 1..=5 {
        let result = request(
            app,
            &path,
            Some(token),
            &[("per_page", "100"), ("page", &page.to_string())],
        )
        .await?;
        let Some(data) = result.data else {
            return result.sso_required.then_some("organization-policy");
        };
        if data["repositories"].as_array()?.iter().any(|item| {
            item["full_name"]
                .as_str()
                .is_some_and(|name| name.eq_ignore_ascii_case(&full_name))
        }) {
            return None;
        }
        if !result.next_page {
            return Some("repository-missing");
        }
    }
    None
}

async fn fetch_repository(
    app: &App,
    repo: &Repository,
    mut token: Option<&str>,
    connected: bool,
) -> Value {
    let path = format!("/repos/{}/{}", repo.owner, repo.name);
    let mut result = json!({"owner": repo.owner, "name": repo.name, "branches": null, "commits": null, "runs": null, "contributors": null});
    let restricted = |res: &Response| matches!(res.status, 401 | 403 | 404);
    let mut metadata = request(app, &path, token, &[]).await;
    if token.is_some()
        && metadata
            .as_ref()
            .is_some_and(|res| !res.limited && restricted(res))
        && let Some(public) = request(app, &path, None, &[])
            .await
            .filter(|res| res.data.is_some())
    {
        metadata = Some(public);
        token = None;
    }
    let Some(data) = metadata.as_ref().and_then(|res| res.data.as_ref()) else {
        result["state"] = json!(match metadata {
            Some(ref response) if response.limited => "rate-limited",
            Some(ref response) if restricted(response) => "restricted",
            _ => "unavailable",
        });
        if result["state"] == "restricted"
            && connected
            && let (Some(response), Some(token)) = (metadata, token)
        {
            let issue = match (response.status, response.sso_required) {
                (401, _) => Some("reconnect"),
                (_, true) => Some("organization-policy"),
                _ => installation_issue(app, repo, token).await,
            };
            if let Some(issue) = issue {
                result["accessIssue"] = json!(issue);
            }
        }
        return result;
    };
    let default = data["default_branch"].as_str();
    let active = repo.branch.as_deref().or(default);
    let commit_path = format!("{path}/commits");
    let branches_path = format!("{path}/branches");
    let runs_path = format!("{path}/actions/runs");
    let contributors_path = format!("{path}/contributors");
    let mut commit_params = vec![("per_page", "15")];
    let mut runs_params = vec![("per_page", "10")];
    if let Some(active) = active.filter(|branch| !branch.is_empty()) {
        commit_params.push(("sha", active));
        runs_params.push(("branch", active));
    }
    let (branches, commits, runs, contributors) = tokio::join!(
        branches(app, &branches_path, token),
        request(app, &commit_path, token, &commit_params),
        request(app, &runs_path, token, &runs_params),
        request(app, &contributors_path, token, &[("per_page", "30")]),
    );
    result["state"] = json!("ready");
    if let Some(default) = default {
        result["defaultBranch"] = json!(default);
    }
    if let Some(active) = active {
        result["activeBranch"] = json!(active);
    }
    result["branches"] = json!(branches);
    result["commits"] = map_array(commits, 409, |item| {
        let message = item["commit"]["message"].as_str()?.split('\n').next()?;
        let title = String::from_utf16_lossy(&message.encode_utf16().take(300).collect::<Vec<_>>());
        let author = item["author"]["login"]
            .as_str()
            .or_else(|| item["commit"]["author"]["name"].as_str())
            .unwrap_or_default();
        Some(
            json!({"sha": item["sha"], "title": title, "author": author, "date": item["commit"]["author"]["date"].as_str().unwrap_or_default()}),
        )
    });
    result["runs"] = json!(runs.and_then(|res| res.data).and_then(|data| data["workflow_runs"].as_array().map(|items| items.iter().map(|run| json!({
        "id": run["id"], "name": run["name"], "branch": run["head_branch"],
        "status": run["conclusion"].as_str().or_else(|| run["status"].as_str()), "date": run["created_at"],
    })).collect::<Vec<_>>())));
    result["contributors"] = map_array(contributors, 204, |item| {
        Some(json!({"login": item["login"].as_str()?, "contributions": item["contributions"]}))
    });
    result
}

fn map_array(
    response: Option<Response>,
    empty_status: u16,
    map: impl Fn(&Value) -> Option<Value>,
) -> Value {
    if response
        .as_ref()
        .is_some_and(|res| res.status == empty_status)
    {
        return json!([]);
    }
    json!(response.and_then(|res| res.data).and_then(|data| {
        data.as_array()
            .map(|rows| rows.iter().filter_map(map).collect::<Vec<_>>())
    }))
}
