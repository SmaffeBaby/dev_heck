use std::time::Duration;

use axum::{
    body::{Body, Bytes},
    extract::{OriginalUri, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
};

use crate::App;

pub async fn auth(
    State(app): State<App>,
    OriginalUri(uri): OriginalUri,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, StatusCode> {
    let (url, key) = app
        .supabase
        .as_ref()
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    let path = uri
        .path()
        .strip_prefix("/internal/supabase/auth/v1/")
        .ok_or(StatusCode::NOT_FOUND)?;
    if !matches!(
        (method.as_str(), path),
        ("GET", "user") | ("POST", "token" | "logout")
    ) {
        return Err(StatusCode::NOT_FOUND);
    }
    let endpoint = with_query(
        &format!("{}/auth/v1/{path}", url.trim_end_matches('/')),
        uri.query(),
    );
    let request = app.http.request(method, endpoint).header("apikey", key);
    forward(
        request,
        &headers,
        body,
        &[
            "authorization",
            "content-type",
            "x-client-info",
            "x-supabase-api-version",
        ],
        &[
            "content-type",
            "retry-after",
            "x-sb-error-code",
            "x-supabase-api-version",
        ],
    )
    .await
}

pub async fn github(
    State(app): State<App>,
    OriginalUri(uri): OriginalUri,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, StatusCode> {
    let path = uri
        .path()
        .strip_prefix("/internal/github/")
        .ok_or(StatusCode::NOT_FOUND)?;
    let host = match (method.as_str(), path) {
        ("POST", "login/oauth/access_token") => "github.com",
        ("GET", "user") => "api.github.com",
        ("POST", path) if path.starts_with("app-manifests/") && path.ends_with("/conversions") => {
            "api.github.com"
        }
        _ => return Err(StatusCode::NOT_FOUND),
    };
    let endpoint = with_query(&format!("https://{host}/{path}"), uri.query());
    let request = app
        .http
        .request(method, endpoint)
        .timeout(Duration::from_secs(8));
    forward(
        request,
        &headers,
        body,
        &[
            "accept",
            "authorization",
            "content-type",
            "user-agent",
            "x-github-api-version",
        ],
        &[
            "content-type",
            "link",
            "retry-after",
            "x-github-sso",
            "x-ratelimit-remaining",
        ],
    )
    .await
}

fn with_query(url: &str, query: Option<&str>) -> String {
    query.map_or_else(|| url.to_owned(), |query| format!("{url}?{query}"))
}

async fn forward(
    mut request: reqwest::RequestBuilder,
    headers: &HeaderMap,
    body: Bytes,
    send_headers: &[&str],
    receive_headers: &[&str],
) -> Result<Response, StatusCode> {
    for &name in send_headers {
        if let Some(value) = headers.get(name) {
            request = request.header(name, value);
        }
    }
    if !body.is_empty() {
        request = request.body(body);
    }
    let upstream = request.send().await.map_err(|_| StatusCode::BAD_GATEWAY)?;
    let mut response = Response::builder().status(upstream.status());
    for &name in receive_headers {
        if let Some(value) = upstream.headers().get(name) {
            response = response.header(name, value);
        }
    }
    let body = upstream
        .bytes()
        .await
        .map_err(|_| StatusCode::BAD_GATEWAY)?;
    response
        .body(Body::from(body))
        .map_err(|_| StatusCode::BAD_GATEWAY)
}
