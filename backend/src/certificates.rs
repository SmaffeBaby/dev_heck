use std::{net::IpAddr, pin::Pin, time::Duration};

use futures_util::future::join_all;
use openssl::{
    asn1::{Asn1Time, Asn1TimeRef},
    hash::MessageDigest,
    ssl::{Ssl, SslContextBuilder, SslMethod, SslVerifyMode},
    x509::{X509, X509NameRef},
};
use serde::Serialize;
use serde_json::{Value, json};
use tokio::{net::TcpStream, time::timeout};
use tokio_openssl::SslStream;

use crate::{BoxError, invalid_data};

struct Endpoint(
    &'static str,
    &'static str,
    &'static str,
    Option<&'static str>,
    &'static str,
    u16,
);

const ENDPOINTS: [Endpoint; 7] = [
    Endpoint(
        "Magnat",
        "magnat",
        "Сервер",
        Some("crm"),
        "192.168.10.250",
        443,
    ),
    Endpoint(
        "Photobank",
        "photobank",
        "Сервер",
        Some("dev"),
        "192.168.10.250",
        8443,
    ),
    Endpoint(
        "SPIEF Connect",
        "spief_connect",
        "Сервер",
        Some("dev"),
        "192.168.10.250",
        8444,
    ),
    Endpoint(
        "Magnat",
        "magnat",
        "Локально",
        Some("crm"),
        "192.168.10.162",
        3003,
    ),
    Endpoint(
        "Photobank",
        "photobank",
        "Локально",
        Some("dev"),
        "192.168.10.162",
        3004,
    ),
    Endpoint(
        "SPIEF Connect",
        "spief_connect",
        "Локально",
        Some("dev"),
        "192.168.10.162",
        3005,
    ),
    Endpoint(
        "dev_check",
        "dev_check",
        "Локально",
        None,
        "localhost",
        3006,
    ),
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Certificate {
    issuer: String,
    addresses: String,
    valid_from: String,
    valid_until: String,
    fingerprint: String,
    pem: String,
}

pub async fn read() -> Vec<Value> {
    join_all(ENDPOINTS.iter().map(|Endpoint(project, name, scope, environment, host, port)| async move {
        let url = if *port == 443 { format!("https://{host}") } else { format!("https://{host}:{port}") };
        let info = timeout(Duration::from_secs(4), inspect(host, *port)).await.ok().and_then(Result::ok);
        json!({
            "project": project, "projectName": name, "scope": scope, "environment": environment, "url": url,
            "certificate": info.as_ref().map(|(cert, _)| cert), "matchesAddress": info.map(|(_, matches)| matches),
        })
    })).await
}

async fn inspect(host: &str, port: u16) -> Result<(Certificate, bool), BoxError> {
    let address = if host == "localhost" {
        std::env::var("DEV_CHECK_TLS_HOST").unwrap_or_else(|_| host.to_owned())
    } else {
        host.to_owned()
    };
    let stream = TcpStream::connect((address.as_str(), port)).await?;
    // Observe the peer certificate. This connection sends no application data.
    let mut context = SslContextBuilder::new(SslMethod::tls_client())?;
    context.set_verify(SslVerifyMode::NONE);
    let mut ssl = Ssl::new(&context.build())?;
    if host.parse::<IpAddr>().is_err() {
        ssl.set_hostname(host)?;
    }
    let mut stream = SslStream::new(ssl, stream)?;
    Pin::new(&mut stream).connect().await?;
    let peer = stream
        .ssl()
        .peer_certificate()
        .ok_or_else(|| invalid_data("missing TLS peer certificate"))?;
    describe(peer, host)
}

fn describe(peer: X509, host: &str) -> Result<(Certificate, bool), BoxError> {
    let address = host.parse::<IpAddr>().ok();
    let mut matches = false;
    let mut names = Vec::new();
    if let Some(alternatives) = peer.subject_alt_names() {
        for name in alternatives.iter() {
            if let Some(bytes) = name.ipaddress() {
                let ip = <[u8; 4]>::try_from(bytes)
                    .map(IpAddr::from)
                    .or_else(|_| <[u8; 16]>::try_from(bytes).map(IpAddr::from));
                if let Ok(ip) = ip {
                    matches |= Some(ip) == address;
                    names.push(format!("IP Address:{ip}"));
                }
            } else if let Some(dns) = name.dnsname() {
                matches |= dns.eq_ignore_ascii_case(host);
                names.push(format!("DNS:{dns}"));
            } else if let Some(uri) = name.uri() {
                names.push(format!("URI:{uri}"));
            } else if let Some(email) = name.email() {
                names.push(format!("email:{email}"));
            }
        }
    }
    let fingerprint = peer
        .digest(MessageDigest::sha256())?
        .iter()
        .map(|byte| format!("{byte:02X}"))
        .collect::<Vec<_>>()
        .join(":");
    Ok((
        Certificate {
            issuer: name_string(peer.issuer_name()),
            addresses: if names.is_empty() {
                name_string(peer.subject_name())
            } else {
                names.join(", ")
            },
            valid_from: date_string(peer.not_before())?,
            valid_until: date_string(peer.not_after())?,
            fingerprint,
            pem: String::from_utf8(peer.to_pem()?)?,
        },
        matches,
    ))
}

fn name_string(name: &X509NameRef) -> String {
    name.entries()
        .filter_map(|entry| {
            Some(format!(
                "{}={}",
                entry.object().nid().short_name().ok()?,
                entry.data().to_string().ok()?
            ))
        })
        .collect::<Vec<_>>()
        .join(", ")
}

fn date_string(date: &Asn1TimeRef) -> Result<String, BoxError> {
    let epoch = Asn1Time::from_unix(0)?;
    let offset = epoch.diff(date)?;
    let seconds = i64::from(offset.days) * 86_400 + i64::from(offset.secs);
    Ok(time::OffsetDateTime::from_unix_timestamp(seconds)?
        .format(&time::format_description::well_known::Rfc3339)?)
}
