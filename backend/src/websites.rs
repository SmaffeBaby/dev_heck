use std::{
    collections::HashMap,
    sync::{Arc, LazyLock},
    time::Duration,
};

use axum::{Json, extract::State, http::StatusCode};
use futures_util::{StreamExt, stream};
use reqwest::{Certificate, Client, Url};
use scraper::{Html, Selector};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::{
    sync::{Mutex, watch},
    time::timeout,
};

use crate::{App, cache::Entry, setting, timestamp_ms};

const MAX_HTML: usize = 192 * 1024;
const MAGNAT: &str = "https://192.168.10.250";
const FAVICON: &str = "/favicon.ico";

#[derive(Clone)]
pub struct Websites {
    magnat: Client,
    browser_url: String,
    metrics: Arc<Mutex<HashMap<String, watch::Receiver<Option<Value>>>>>,
}

impl Websites {
    pub fn from_env() -> Result<Self, reqwest::Error> {
        let magnat = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .tls_certs_only([Certificate::from_pem(include_bytes!("../magnat-ca.crt"))?])
            .build()?;
        let browser_url = setting("WEBSITE_BROWSER_URL")
            .unwrap_or_else(|| "http://website-browser:3011/measure".into());
        Ok(Self {
            magnat,
            browser_url,
            metrics: Arc::default(),
        })
    }
}

#[derive(Deserialize)]
pub struct Measurement {
    url: String,
}

fn project_url(address: &str) -> Option<Url> {
    let url = Url::parse(address).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    let valid = match host {
        "192.168.10.250" => url.port().is_none_or(|port| port >= 1024),
        "192.168.10.162" => matches!(url.port(), Some(3003..=3005)),
        name => {
            url.port().is_none()
                && name.strip_suffix(".app.devcheck.ru").is_some_and(|label| {
                    label.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
                        && label.bytes().all(|byte| {
                            byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-'
                        })
                })
        }
    };
    valid.then_some(url)
}

fn same_origin(value: &str, base: &Url) -> Option<Url> {
    let candidate = base.join(value).ok()?;
    (candidate.origin() == base.origin()
        && candidate.username().is_empty()
        && candidate.password().is_none())
    .then_some(candidate)
}

pub async fn metadata(
    State(app): State<App>,
    Json(addresses): Json<Vec<String>>,
) -> Result<Json<HashMap<String, Value>>, StatusCode> {
    let results = stream::iter(addresses)
        .map(|address| {
            let app = &app;
            async move {
                let url = project_url(&address)?;
                Some((address, cached_metadata(app, url).await))
            }
        })
        .buffer_unordered(8)
        .filter_map(std::future::ready)
        .collect()
        .await;
    Ok(Json(results))
}

async fn cached_metadata(app: &App, url: Url) -> Value {
    let digest = openssl::sha::sha256(url.as_str().as_bytes());
    let key = format!(
        "dev-check:v1:website-metadata:{}",
        digest
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    );
    if let Some(entry) = app.cache.get(&key).await {
        return entry.value;
    }
    let origin = url.origin().ascii_serialization();
    let client = if origin == MAGNAT {
        &app.websites.magnat
    } else {
        &app.http
    };
    let deadline = Duration::from_secs(if origin == MAGNAT { 8 } else { 3 });
    let metadata = timeout(deadline, read_html(client, url.clone()))
        .await
        .ok()
        .flatten();
    let (value, ttl) = match metadata {
        Some((page, url)) => (parse_metadata(&page, &url), 300),
        None => (
            json!({"favicon": url.join(FAVICON).expect("valid favicon").as_str()}),
            30,
        ),
    };
    let entry = Entry {
        collected_at: timestamp_ms(),
        value,
    };
    app.cache.put_entry(&key, &entry, ttl).await;
    entry.value
}

async fn read_html(client: &Client, mut url: Url) -> Option<(Vec<u8>, Url)> {
    for _ in 0..4 {
        let mut response = client
            .get(url.clone())
            .header("Accept", "text/html")
            .send()
            .await
            .ok()?;
        if matches!(response.status().as_u16(), 301 | 302 | 303 | 307 | 308) {
            url = same_origin(response.headers().get("location")?.to_str().ok()?, &url)?;
            continue;
        }
        if !response.status().is_success()
            || !response
                .headers()
                .get("content-type")?
                .to_str()
                .ok()?
                .to_ascii_lowercase()
                .starts_with("text/html")
        {
            return None;
        }
        let mut body = Vec::new();
        while body.len() < MAX_HTML {
            let Some(chunk) = response.chunk().await.ok()? else {
                break;
            };
            body.extend_from_slice(&chunk[..(MAX_HTML - body.len()).min(chunk.len())]);
        }
        return Some((body, url));
    }
    None
}

fn parse_metadata(page: &[u8], url: &Url) -> Value {
    static HEAD: LazyLock<Selector> =
        LazyLock::new(|| Selector::parse("html > head").expect("valid head selector"));
    let html = Html::parse_document(&String::from_utf8_lossy(page));
    let head = html.select(&HEAD).next();
    let base = head
        .iter()
        .flat_map(|node| node.child_elements())
        .filter(|node| node.value().name() == "base")
        .find_map(|node| node.attr("href").filter(|href| !href.is_empty()))
        .and_then(|href| same_origin(href, url));
    let base = base.as_ref().unwrap_or(url);
    let mut favicon = None;
    let mut touch_icon = None;
    let mut descriptions = HashMap::new();
    for element in head.iter().flat_map(|node| node.child_elements()) {
        if element.value().name() == "meta" {
            let name = element
                .attr("name")
                .filter(|name| !name.is_empty())
                .or_else(|| element.attr("property"));
            if let (Some(name), Some(content)) = (name, element.attr("content")) {
                let content = content.split_whitespace().collect::<Vec<_>>().join(" ");
                if !content.is_empty() {
                    descriptions
                        .entry(name.trim().to_ascii_lowercase())
                        .or_insert(content);
                }
            }
        }
        if element.value().name() == "link"
            && let Some(href) = element
                .attr("href")
                .map(str::trim)
                .filter(|href| !href.is_empty())
        {
            let rel = element.attr("rel").unwrap_or_default().to_ascii_lowercase();
            for kind in rel.split_whitespace() {
                match kind {
                    "icon" if favicon.is_none() => favicon = same_origin(href, base),
                    "apple-touch-icon" | "apple-touch-icon-precomposed" if touch_icon.is_none() => {
                        touch_icon = same_origin(href, base)
                    }
                    _ => {}
                }
            }
        }
    }
    let favicon = favicon
        .or(touch_icon)
        .unwrap_or_else(|| url.join(FAVICON).expect("valid favicon"));
    let mut result = json!({"favicon": favicon.as_str()});
    if let Some(description) = [
        "description",
        "discription",
        "og:description",
        "twitter:description",
    ]
    .into_iter()
    .find_map(|key| descriptions.get(key))
    {
        let text = if description.encode_utf16().count() > 360 {
            let mut used = 0;
            let cutoff = description
                .char_indices()
                .find(|(_, ch)| {
                    used += ch.len_utf16();
                    used > 359
                })
                .map_or(description.len(), |(offset, _)| offset);
            format!("{}…", description[..cutoff].trim_end())
        } else {
            description.to_owned()
        };
        result["description"] = json!(text);
    }
    result
}

pub async fn measure(State(app): State<App>, Json(input): Json<Measurement>) -> Json<Value> {
    let Some(url) = project_url(&input.url) else {
        return Json(json!({"error":"no-site"}));
    };
    let mut receiver = {
        let mut active = app.websites.metrics.lock().await;
        let address = url.to_string();
        if let Some(receiver) = active.get(&address) {
            receiver.clone()
        } else {
            let (sender, receiver) = watch::channel(None);
            active.insert(address.clone(), receiver.clone());
            let app = app.clone();
            tokio::spawn(async move {
                sender.send_replace(Some(measure_website(&app, &address).await));
                app.websites.metrics.lock().await.remove(&address);
            });
            receiver
        }
    };
    let result = receiver
        .wait_for(Option::is_some)
        .await
        .ok()
        .and_then(|value| value.clone());
    Json(result.unwrap_or_else(|| json!({"error":"browser"})))
}

async fn measure_website(app: &App, address: &str) -> Value {
    let result = app
        .http
        .post(&app.websites.browser_url)
        .json(&json!({"url": address}))
        .timeout(Duration::from_secs(38))
        .send()
        .await;
    let parse = async { result?.json::<Value>().await };
    let mut result = match parse.await {
        Ok(result) => result,
        Err(error) => {
            return json!({"error": if error.is_timeout() { "timeout" } else { "browser" }});
        }
    };
    if result.get("error").is_some() {
        return result;
    }
    if result["metrics"]["resources"].is_null() {
        return json!({"error":"browser"});
    }
    let Some(metrics) = result["metrics"].as_object_mut() else {
        return json!({"error":"browser"});
    };
    for field in [
        "totalMs",
        "downloadMs",
        "transferredBytes",
        "dnsMs",
        "tcpMs",
        "tlsMs",
    ] {
        metrics.insert(field.into(), Value::Null);
    }
    let http_version = match metrics.get("protocol").and_then(Value::as_str) {
        Some("h2") => "2",
        Some("h3") => "3",
        _ => "1.1",
    };
    metrics.insert("httpVersion".into(), json!(http_version));
    result
}
