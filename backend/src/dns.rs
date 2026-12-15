use std::{collections::HashSet, net::Ipv6Addr, sync::Arc, time::Duration};

use axum::{Json, extract::State, http::StatusCode};
use futures_util::{StreamExt, stream};
use reqwest::{Method, Response};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until, timeout_at},
};

use crate::{App, BoxError, invalid_data, setting, timestamp_iso};

pub const ZONE: &str = "devcheck.ru";
const TYPES: [(&str, u16); 11] = [
    ("A", 1),
    ("AAAA", 28),
    ("CNAME", 5),
    ("MX", 15),
    ("TXT", 16),
    ("SRV", 33),
    ("CAA", 257),
    ("NS", 2),
    ("SOA", 6),
    ("HTTPS", 65),
    ("SVCB", 64),
];
const UNCERTAIN_DELETE: &str =
    "Timeweb не подтвердил удаление. Обновите список перед повторной попыткой.";

#[derive(Serialize, Deserialize, PartialEq)]
pub struct Record {
    id: String,
    name: String,
    #[serde(rename = "type")]
    kind: String,
    value: String,
    ttl: Option<u64>,
}

#[derive(Deserialize)]
struct ProviderRecord {
    id: u64,
    fqdn: String,
    #[serde(rename = "type")]
    kind: String,
    ttl: Option<u64>,
    data: ProviderData,
}

#[derive(Deserialize)]
struct ProviderData {
    subdomain: Option<String>,
    value: Option<String>,
    priority: Option<u64>,
    service: Option<String>,
    protocol: Option<String>,
    host: Option<String>,
    weight: Option<u64>,
    port: Option<u64>,
}

#[derive(Deserialize)]
struct Records {
    dns_records: Vec<ProviderRecord>,
}

#[derive(Deserialize)]
struct DnsReply {
    #[serde(rename = "Status")]
    status: u8,
    #[serde(rename = "TC", default)]
    truncated: bool,
    #[serde(rename = "Answer", default)]
    answers: Vec<DnsReplyAnswer>,
}

#[derive(Deserialize)]
struct DnsReplyAnswer {
    name: String,
    #[serde(rename = "type")]
    kind: u16,
    #[serde(rename = "TTL")]
    ttl: Option<u64>,
    data: String,
}

#[derive(Serialize)]
pub struct Answer {
    pub value: String,
    ttl: Option<u64>,
}

#[derive(Deserialize)]
pub struct Check {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    value: String,
}

#[derive(Deserialize)]
pub struct Prepared {
    pub domain: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub request: CreateRequest,
}

#[derive(Deserialize)]
pub struct CreateRequest {
    pub version: u8,
    pub host: String,
    pub body: Value,
}

fn code(kind: &str) -> Option<u16> {
    TYPES
        .into_iter()
        .find(|(name, _)| *name == kind)
        .map(|(_, code)| code)
}

fn normalize(name: &str) -> String {
    name.strip_suffix('.').unwrap_or(name).to_lowercase()
}

fn valid_name(name: &str) -> bool {
    name.len() <= 253
        && (name == ZONE || name.ends_with(".devcheck.ru"))
        && name.split('.').enumerate().all(|(index, label)| {
            (index == 0 && label == "*")
                || ((1..=63).contains(&label.len())
                    && label.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_'
                    }))
        })
}

fn unquote_txt(value: &str) -> String {
    let input = value.as_bytes();
    let mut offset = 0;
    let mut output = Vec::new();
    while input.get(offset) == Some(&b'"') {
        offset += 1;
        loop {
            match input.get(offset).copied() {
                Some(b'"') => {
                    offset += 1;
                    break;
                }
                Some(b'\\') => {
                    offset += 1;
                    if let Some(decimal) = input
                        .get(offset..offset + 3)
                        .filter(|bytes| bytes.iter().all(u8::is_ascii_digit))
                    {
                        let number = decimal
                            .iter()
                            .fold(0_u16, |n, b| n * 10 + u16::from(b - b'0'));
                        output.push(number as u8);
                        offset += 3;
                    } else if let Some(byte) = input.get(offset) {
                        output.push(*byte);
                        offset += 1;
                    }
                }
                Some(byte) => {
                    output.push(byte);
                    offset += 1;
                }
                None => return value.to_owned(),
            }
        }
        if offset == input.len() {
            return String::from_utf8_lossy(&output).into_owned();
        }
        let remain = &value[offset..];
        let trimmed = remain.trim_start();
        if trimmed.len() == remain.len() {
            break;
        }
        offset += remain.len() - trimmed.len();
    }
    value.to_owned()
}

fn canonical(kind: &str, value: &str) -> String {
    if kind == "TXT" {
        return value.to_owned();
    }
    let value = value.trim();
    if kind == "AAAA" {
        return value
            .parse::<Ipv6Addr>()
            .map_or_else(|_| value.to_owned(), |ip| format!("{:x?}", ip.segments()));
    }
    if matches!(kind, "CNAME" | "NS") {
        return normalize(value);
    }
    if kind == "CAA" {
        if let Some((flags, rest)) = value.split_once(char::is_whitespace)
            && let Some((tag, data)) = rest.trim_start().split_once(char::is_whitespace)
            && flags.bytes().all(|byte| byte.is_ascii_digit())
            && !data.trim_start().is_empty()
        {
            return format!(
                "{flags} {} {}",
                tag.to_lowercase(),
                unquote_txt(data.trim_start())
            );
        }
        return value.to_owned();
    }
    let mut fields: Vec<String> = value.split_whitespace().map(str::to_owned).collect();
    match kind {
        "SOA" => {
            fields.resize(fields.len().max(2), String::new());
            fields[0] = normalize(&fields[0]);
            fields[1] = normalize(&fields[1]);
        }
        "MX" | "SRV" | "HTTPS" | "SVCB" => {
            let index = if kind == "SRV" { 3 } else { 1 };
            if let Some(target) = fields.get_mut(index).filter(|target| *target != ".") {
                *target = normalize(target);
            }
        }
        _ => return value.to_owned(),
    }
    fields.join(" ")
}

pub async fn resolve(app: &App, name: &str, kind: &str) -> Option<Vec<Answer>> {
    let kind_code = code(kind)?;
    let reply: DnsReply = app
        .http
        .get("https://dns.google/resolve")
        .query(&[("name", name), ("type", &kind_code.to_string())])
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()?;
    match (reply.truncated, reply.status) {
        (false, 0) => Some(
            reply
                .answers
                .into_iter()
                .filter(|answer| answer.kind == kind_code && normalize(&answer.name) == name)
                .map(|answer| Answer {
                    value: if kind == "TXT" {
                        unquote_txt(&answer.data)
                    } else {
                        answer.data
                    },
                    ttl: answer.ttl,
                })
                .collect(),
        ),
        (false, 3) => Some(Vec::new()),
        _ => None,
    }
}

fn assess(kind: &str, expected: &str, result: Option<&[Answer]>) -> Value {
    let answers = result
        .unwrap_or_default()
        .iter()
        .map(|answer| &answer.value)
        .collect::<Vec<_>>();
    let status = if code(kind).is_none() {
        "unsupported"
    } else if result.is_none() {
        "unavailable"
    } else if answers.is_empty() {
        "missing"
    } else if answers
        .iter()
        .any(|answer| canonical(kind, answer) == canonical(kind, expected))
    {
        "matched"
    } else if matches!(kind, "SVCB" | "HTTPS")
        && answers.iter().any(|answer| answer.starts_with("\\#"))
    {
        "unsupported"
    } else {
        "different"
    };
    json!({"checkedAt": timestamp_iso(), "answers": answers, "status": status})
}

pub async fn check(
    State(app): State<App>,
    Json(input): Json<Check>,
) -> Result<Json<Value>, StatusCode> {
    let name = normalize(&input.name);
    if !valid_name(&name)
        || code(&input.kind).is_none()
        || input.value.encode_utf16().count() > 65_535
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let answers = resolve(&app, &name, &input.kind).await;
    Ok(Json(assess(&input.kind, &input.value, answers.as_deref())))
}

pub fn read_token() -> Option<String> {
    token("TIMEWEB_CLOUD_TOKEN")
}
pub fn write_token() -> Option<String> {
    token("TIMEWEB_CLOUD_WRITE_TOKEN").or_else(read_token)
}

fn token(name: &str) -> Option<String> {
    setting(name)
        .map(|token| token.trim().to_owned())
        .filter(|token| !token.is_empty())
}

async fn timeweb(
    app: &App,
    method: Method,
    token: &str,
    path: &str,
    body: Option<&Value>,
) -> Result<Response, reqwest::Error> {
    let request = app
        .http
        .request(method, format!("https://api.timeweb.cloud{path}"))
        .bearer_auth(token)
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(6));
    match body {
        Some(body) => request.json(body),
        None => request,
    }
    .send()
    .await
}

async fn read_timeweb(app: &App, token: &str) -> Result<Vec<Record>, BoxError> {
    let records: Records = timeweb(
        app,
        Method::GET,
        token,
        &format!("/api/v2/domains/{ZONE}/dns-records"),
        None,
    )
    .await?
    .error_for_status()?
    .json()
    .await?;
    records
        .dns_records
        .into_iter()
        .map(|record| {
            let mut name = normalize(&record.fqdn);
            if let Some(subdomain) = record
                .data
                .subdomain
                .as_deref()
                .filter(|value| !value.is_empty() && *value != "@")
            {
                name = format!("{}.{name}", subdomain.to_lowercase());
            }
            let data = record.data;
            let value = if record.kind == "SRV" {
                let prefix = [data.service, data.protocol]
                    .into_iter()
                    .flatten()
                    .filter(|label| !label.is_empty())
                    .collect::<Vec<_>>()
                    .join(".")
                    .to_lowercase();
                if !prefix.is_empty() && !name.starts_with(&format!("{prefix}.")) {
                    name = format!("{prefix}.{name}");
                }
                format!(
                    "{} {} {} {}",
                    data.priority.unwrap_or(0),
                    data.weight.unwrap_or(0),
                    data.port.map(|port| port.to_string()).unwrap_or_default(),
                    data.host.unwrap_or_default()
                )
            } else {
                let value = data.value.unwrap_or_default();
                data.priority
                    .map_or_else(|| value.clone(), |priority| format!("{priority} {value}"))
            };
            if !valid_name(&name) {
                return Err(invalid_data("invalid Timeweb record name").into());
            }
            Ok(Record {
                id: format!("timeweb:{}", record.id),
                name,
                kind: record.kind,
                value,
                ttl: record.ttl,
            })
        })
        .collect()
}

async fn answers(
    app: &App,
    questions: Vec<(String, String)>,
) -> std::collections::HashMap<(String, String), Option<Vec<Answer>>> {
    let deadline = Instant::now() + Duration::from_secs(12);
    let mut seen = HashSet::new();
    let unique = questions
        .into_iter()
        .filter(|question| seen.insert(question.clone()));
    stream::iter(unique)
        .map(|(name, kind)| async move {
            let result = timeout_at(deadline, resolve(app, &name, &kind))
                .await
                .ok()
                .flatten();
            ((name, kind), result)
        })
        .buffer_unordered(12)
        .collect()
        .await
}

pub async fn snapshot(
    State(app): State<App>,
    Json(names): Json<Vec<String>>,
) -> Result<Json<Value>, StatusCode> {
    if names.len() > 201 || names.iter().any(|name| !valid_name(name)) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut notices = Vec::new();
    if let Some(token) = read_token() {
        match read_timeweb(&app, &token).await {
            Ok(records) => {
                let questions = records
                    .iter()
                    .filter(|record| code(&record.kind).is_some())
                    .map(|r| (r.name.clone(), r.kind.clone()))
                    .collect();
                let results = answers(&app, questions).await;
                let records = records
                    .into_iter()
                    .map(|record| {
                        let check = assess(
                            &record.kind,
                            &record.value,
                            results
                                .get(&(record.name.clone(), record.kind.clone()))
                                .and_then(|result| result.as_deref()),
                        );
                        let mut record = json!(record);
                        record["check"] = check;
                        record
                    })
                    .collect::<Vec<_>>();
                return Ok(Json(
                    json!({"source":"timeweb", "records": records, "notice": null}),
                ));
            }
            Err(_) => notices.push(
                "Не удалось загрузить зону из Timeweb Cloud. Проверьте доступ токена к домену.",
            ),
        }
    }
    let mut questions = TYPES
        .map(|(kind, _)| (ZONE.to_owned(), kind.to_owned()))
        .to_vec();
    let mut seen = HashSet::new();
    for name in names.into_iter().filter(|name| name != ZONE) {
        if seen.insert(name.clone()) {
            questions.extend(
                ["A", "AAAA", "CNAME", "HTTPS"].map(|kind| (name.clone(), kind.to_owned())),
            );
        }
    }
    let results = answers(&app, questions.clone()).await;
    let mut records = Vec::new();
    for (name, kind) in questions {
        if let Some(Some(found)) = results.get(&(name.clone(), kind.clone())) {
            records.extend(found.iter().map(|answer| json!({
                "id": json!([name, kind, answer.value]).to_string(), "name": name, "type": kind,
                "value": answer.value, "ttl": answer.ttl, "check": assess(&kind, &answer.value, Some(found)),
            })));
        }
    }
    if results.values().any(Option::is_none) {
        notices.push(
            "Публичный DNS ответил не на все запросы. Часть записей может отсутствовать в списке.",
        );
    }
    Ok(Json(
        json!({"source": "public", "notice": (!notices.is_empty()).then(|| notices.join(" ")), "records": records}),
    ))
}

fn creation_error(status: Option<u16>) -> &'static str {
    match status {
        Some(401 | 403) => {
            "Timeweb отклонил запрос. Проверьте токен и права управления доменом devcheck.ru."
        }
        Some(404) => "Timeweb не нашёл домен или поддомен.",
        Some(409) => "Такая запись уже существует или конфликтует с другой записью Timeweb.",
        Some(400 | 422) => {
            "Timeweb отклонил параметры записи. Проверьте значения и существующие записи хоста."
        }
        Some(429) => "Timeweb ограничил частоту запросов. Попробуйте позже.",
        _ => "Timeweb не подтвердил создание записи. Обновите список перед повторной отправкой.",
    }
}

pub async fn publish(app: &App, record: &Prepared) -> Result<(), &'static str> {
    let token = write_token().ok_or(
        "Для добавления записи настройте серверный токен Timeweb с правом управления доменом.",
    )?;
    let CreateRequest {
        version,
        host,
        body,
    } = &record.request;
    let path = format!("/api/v{version}/domains/{host}/dns-records");
    let post = || timeweb(app, Method::POST, &token, &path, Some(body));
    let mut response = post().await.map_err(|_| creation_error(None))?;
    if response.status() == StatusCode::NOT_FOUND && *version == 2 && host != ZONE {
        let subdomain = host
            .strip_suffix(".devcheck.ru")
            .expect("verified subdomain");
        let endpoint = format!("/api/v1/domains/{ZONE}/subdomains/{subdomain}");
        let created = timeweb(app, Method::POST, &token, &endpoint, None)
            .await
            .map_err(|_| creation_error(None))?;
        if !created.status().is_success() && created.status() != StatusCode::CONFLICT {
            return Err(creation_error(Some(created.status().as_u16())));
        }
        response = post().await.map_err(|_| creation_error(None))?;
    }
    if response.status().is_success() {
        Ok(())
    } else {
        Err(creation_error(Some(response.status().as_u16())))
    }
}

pub async fn create(
    State(app): State<App>,
    Json(record): Json<Prepared>,
) -> Result<Json<Value>, StatusCode> {
    let request = &record.request;
    let valid_request = match request.version {
        1 => {
            request.host == ZONE
                && request.body["subdomain"].as_str().unwrap_or(ZONE) == record.domain
                && matches!(record.kind.as_str(), "A" | "AAAA" | "TXT" | "CNAME" | "MX")
        }
        2 => request.host == record.domain && record.kind == "SRV",
        _ => false,
    };
    if !valid_request || !valid_name(&record.domain) || request.body["type"] != record.kind {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok(Json(match publish(&app, &record).await {
        Ok(()) => json!({"domain": record.domain, "type": record.kind}),
        Err(error) => json!({"error": error}),
    }))
}

struct DeleteBatch {
    scheduled: Instant,
    error: Option<&'static str>,
}

async fn delete_request(
    app: &App,
    token: &str,
    host: &str,
    id: &str,
    batch: &Mutex<DeleteBatch>,
    deadline: Instant,
) -> Result<Response, &'static str> {
    let scheduled = {
        let mut batch = batch.lock().await;
        if let Some(error) = batch.error {
            return Err(error);
        }
        let scheduled = batch.scheduled.max(Instant::now());
        batch.scheduled = scheduled + Duration::from_millis(80);
        scheduled
    };
    let path = format!("/api/v2/domains/{host}/dns-records/{id}");
    timeout_at(deadline, async {
        sleep_until(scheduled).await;
        if let Some(error) = batch.lock().await.error {
            return Err(error);
        }
        let response = timeweb(app, Method::DELETE, token, &path, None)
            .await
            .map_err(|_| UNCERTAIN_DELETE)?;
        let error = match response.status().as_u16() {
            401 | 403 => Some("У токена Timeweb нет доступа на удаление записи."),
            429 => Some("Timeweb ограничил частоту запросов. Попробуйте позже."),
            _ => None,
        };
        if let Some(error) = error {
            batch.lock().await.error = Some(error);
            return Err(error);
        }
        Ok(response)
    })
    .await
    .unwrap_or(Err(UNCERTAIN_DELETE))
}

fn record_domain(record: &Record) -> &str {
    if record.kind == "SRV"
        && record.name.starts_with('_')
        && let Some((_, rest)) = record.name.split_once("._")
        && let Some((_, domain)) = rest.split_once('.')
    {
        return domain;
    }
    &record.name
}

pub async fn delete(
    State(app): State<App>,
    Json(records): Json<Vec<Record>>,
) -> Result<Json<Value>, StatusCode> {
    let mut seen = HashSet::new();
    let valid_id = |id: &str| {
        id.strip_prefix("timeweb:").is_some_and(|id| {
            !id.starts_with('0')
                && id.bytes().all(|b| b.is_ascii_digit())
                && id
                    .parse::<u64>()
                    .is_ok_and(|id| id > 0 && id <= 9_007_199_254_740_991)
        })
    };
    if records.is_empty()
        || records.iter().any(|record| {
            !valid_id(&record.id)
                || !valid_name(&record.name)
                || !(1..=24).contains(&record.kind.len())
                || !record
                    .kind
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
                || record.value.encode_utf16().count() > 65_535
                || !seen.insert(&record.id)
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let Some(token) = write_token() else {
        return Ok(Json(
            json!({"results": [], "error": "Настройте серверный токен Timeweb с правом управления доменом."}),
        ));
    };
    let Ok(current) = read_timeweb(&app, &read_token().unwrap_or_else(|| token.clone())).await
    else {
        return Ok(Json(
            json!({"results": [], "error": "Не удалось сверить выбранные записи с зоной Timeweb. Проверьте доступ к домену."}),
        ));
    };
    let current = current
        .iter()
        .map(|record| (record.id.as_str(), record))
        .collect::<std::collections::HashMap<_, _>>();
    let now = Instant::now();
    let deadline = now + Duration::from_secs(20);
    let batch = Arc::new(Mutex::new(DeleteBatch {
        scheduled: now,
        error: None,
    }));
    let results = stream::iter(records)
        .map(|record| {
            let existing = current.get(record.id.as_str()).copied();
            let (app, token, batch) = (&app, &token, batch.clone());
            async move {
                let failed = |error| json!({"id": record.id, "status": "failed", "error": error});
                match existing {
                    None => return json!({"id": record.id, "status": "absent"}),
                    Some(existing) if existing != &record => {
                        return failed(
                            "Запись изменилась в Timeweb. Проверьте её перед удалением.",
                        );
                    }
                    _ => {}
                }
                if Instant::now() >= deadline {
                    return failed("Время запроса истекло. Запустите удаление оставшихся записей.");
                }
                let id = record.id.trim_start_matches("timeweb:");
                let mut response = delete_request(app, token, ZONE, id, &batch, deadline).await;
                let host = record_domain(&record);
                if host != ZONE
                    && response
                        .as_ref()
                        .is_ok_and(|response| response.status() == StatusCode::NOT_FOUND)
                {
                    response = delete_request(app, token, host, id, &batch, deadline).await;
                }
                match response {
                    Ok(response) if response.status().is_success() => {
                        json!({"id": record.id, "status": "deleted"})
                    }
                    Ok(response) => failed(match response.status().as_u16() {
                        404 => "Timeweb не нашёл запись по её ID.",
                        409 => "Timeweb сообщил о конфликте при удалении записи.",
                        _ => UNCERTAIN_DELETE,
                    }),
                    Err(error) => failed(error),
                }
            }
        })
        .buffer_unordered(4)
        .collect::<Vec<_>>()
        .await;
    Ok(Json(json!({"results": results})))
}

pub async fn ensure_publication(app: &App, host: &str) -> Result<(), &'static str> {
    const ADDRESS: &str = "5.17.30.163";
    let Some(read_token) = read_token().or_else(write_token) else {
        return if ready_for_publication(app, host).await {
            Ok(())
        } else {
            Err("Для создания DNS-записи нужен токен Timeweb с правом управления доменом.")
        };
    };
    let Ok(records) = read_timeweb(app, &read_token).await else {
        return if ready_for_publication(app, host).await {
            Ok(())
        } else {
            Err("Не удалось прочитать DNS-зону Timeweb. Проверьте токен и доступ к домену.")
        };
    };
    let classify = |records: &[Record]| {
        let mut has_address = false;
        for record in records.iter().filter(|record| record.name == host) {
            match record.kind.as_str() {
                "A" if record.value == ADDRESS => has_address = true,
                "A" | "AAAA" | "CNAME" => {
                    return Err(
                        "В Timeweb уже есть конфликтующая DNS-запись для этого адреса. Проверьте записи A, AAAA и CNAME.",
                    );
                }
                _ => {}
            }
        }
        Ok(has_address)
    };
    if classify(&records)? {
        return Ok(());
    }
    let record = Prepared {
        domain: host.to_owned(),
        kind: "A".into(),
        request: CreateRequest {
            version: 1,
            host: ZONE.into(),
            body: json!({"type":"A", "ttl":600, "value": ADDRESS, "subdomain": host}),
        },
    };
    if let Err(error) = publish(app, &record).await {
        if read_timeweb(app, &read_token)
            .await
            .is_ok_and(|records| classify(&records) == Ok(true))
        {
            return Ok(());
        }
        return Err(error);
    }
    Ok(())
}

pub async fn ready_for_publication(app: &App, host: &str) -> bool {
    let (a, aaaa) = tokio::join!(resolve(app, host, "A"), resolve(app, host, "AAAA"));
    a.is_some_and(|a| a.len() == 1 && a[0].value == "5.17.30.163")
        && aaaa.is_some_and(|aaaa| aaaa.is_empty())
}
