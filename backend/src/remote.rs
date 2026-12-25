use std::{borrow::Cow, path::PathBuf, sync::Arc, time::Duration};

use axum::{Json, extract::State, http::StatusCode};
use base64::{
    Engine as _,
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD},
};
use russh::{
    ChannelMsg, Preferred, client,
    keys::{Algorithm, PublicKeyBase64, PublicKeyOrCertificate},
};
use serde::{Deserialize, Serialize};
use tokio::{sync::mpsc, time::timeout};

use crate::{App, BoxError, invalid_data, setting, unavailable};

const MAX_OUTPUT: usize = 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Environment {
    Dev,
    Crm,
}

impl Environment {
    pub const ALL: [Self; 2] = [Self::Dev, Self::Crm];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Dev => "dev",
            Self::Crm => "crm",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Deserialize)]
pub enum Script {
    #[serde(rename = "server-inventory.py")]
    Inventory,
    #[serde(rename = "dev-projects.py")]
    Projects,
    #[serde(rename = "dev-trash.py")]
    Trash,
    #[serde(rename = "publish-project.py")]
    Publish,
    #[serde(rename = "publish-public-project.py")]
    PublicSite,
    #[serde(rename = "container-actions.py")]
    Containers,
    #[serde(rename = "project-files.py")]
    Files,
    #[serde(rename = "machine-metrics.py")]
    Metrics,
    #[serde(rename = "project-git.py")]
    Git,
}

impl Script {
    fn files(self, args: &[String]) -> &'static [&'static str] {
        match self {
            Self::Inventory => &[
                "machine-metrics.py",
                "storage-inventory.py",
                "backup-cleanup.py",
                "project-containers.py",
                "server-inventory.py",
            ],
            Self::Projects => &[
                "project-containers.py",
                "project-scaffold.py",
                "dev-projects.py",
            ],
            Self::Trash => &["dev-trash.py"],
            Self::Publish => &["publish-project.py"],
            Self::PublicSite => &[
                "project-scaffold.py",
                "public-site-container.py",
                "publish-public-project.py",
            ],
            Self::Containers if args.get(2).is_some_and(|action| action == "delete-release") => &[
                "project-containers.py",
                "project-release-storage.py",
                "delete-release.py",
            ],
            Self::Containers
                if args
                    .get(2)
                    .is_some_and(|action| action == "release-storage") =>
            {
                &[
                    "project-containers.py",
                    "public-site-container.py",
                    "project-release-storage.py",
                    "container-actions.py",
                ]
            }
            Self::Containers => &[
                "project-containers.py",
                "public-site-container.py",
                "container-actions.py",
            ],
            Self::Files if args.get(2).is_some_and(|action| action == "architecture") => &[
                "project-containers.py",
                "project-scaffold.py",
                "project-dom.py",
                "project-architecture.py",
                "project-files.py",
            ],
            Self::Files => &["project-containers.py", "project-files.py"],
            Self::Metrics => &["machine-metrics.py"],
            Self::Git => &["project-git.py"],
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Invocation {
    pub environment: Environment,
    pub file: Script,
    pub args: Vec<String>,
    pub timeout: u64,
    #[serde(default)]
    pub pass_sudo_password: bool,
    pub input: Option<String>,
}

#[derive(Serialize)]
pub struct Output {
    pub code: u32,
    pub output: String,
}

pub struct PinnedKey(Vec<u8>);

impl client::Handler for PinnedKey {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let PublicKeyOrCertificate::PublicKey { key, .. } = key else {
            return Ok(false);
        };
        let presented = key.public_key_bytes();
        Ok(presented.len() == self.0.len() && openssl::memcmp::eq(&presented, &self.0))
    }
}

#[derive(Clone)]
pub struct Remote(Arc<PathBuf>);

impl Remote {
    pub fn new(path: PathBuf) -> Self {
        Self(Arc::new(path))
    }

    pub async fn connect(
        environment: Environment,
    ) -> Result<(client::Handle<PinnedKey>, String), BoxError> {
        let prefix = format!("INVENTORY_{}_", environment.as_str().to_ascii_uppercase());
        let missing = || invalid_data("missing inventory SSH configuration");
        let read = |key| setting(&format!("{prefix}{key}")).ok_or_else(missing);
        let host = setting("INVENTORY_HOST").ok_or_else(missing)?;
        let port = read("PORT")?.parse::<u16>()?;
        let user = read("USER")?;
        let password = read("PASSWORD")?;
        let encoded_key = read("HOST_KEY")?;
        let key = STANDARD
            .decode(&encoded_key)
            .or_else(|_| STANDARD_NO_PAD.decode(&encoded_key))?;
        if port == 0 || key.is_empty() {
            return Err(missing().into());
        }
        let config = Arc::new(client::Config {
            preferred: Preferred {
                key: Cow::Borrowed(&[Algorithm::Ed25519]),
                ..Preferred::default()
            },
            keepalive_interval: Some(Duration::from_secs(30)),
            ..Default::default()
        });
        let session = timeout(Duration::from_secs(8), async {
            let mut session =
                client::connect(config, (host.as_str(), port), PinnedKey(key)).await?;
            if !session
                .authenticate_password(user, &password)
                .await?
                .success()
            {
                return Err(invalid_data("inventory SSH authentication rejected").into());
            }
            Ok::<_, BoxError>(session)
        })
        .await??;
        Ok((session, password))
    }

    pub async fn json(
        &self,
        environment: Environment,
        file: Script,
        args: &[&str],
        seconds: u64,
        sudo: bool,
    ) -> Result<serde_json::Value, BoxError> {
        let result = self
            .execute(
                Invocation {
                    environment,
                    file,
                    args: args.iter().map(|arg| (*arg).into()).collect(),
                    timeout: seconds,
                    pass_sudo_password: sudo,
                    input: None,
                },
                None,
            )
            .await?;
        if result.code != 0 {
            return Err(invalid_data("remote script returned a failure status").into());
        }
        Ok(serde_json::from_str(&result.output)?)
    }

    pub async fn publication(
        &self,
        operation: &str,
        name: &str,
        seconds: u64,
    ) -> Result<u32, BoxError> {
        let output = self
            .execute(
                Invocation {
                    environment: Environment::Dev,
                    file: Script::PublicSite,
                    args: vec![operation.into(), name.into()],
                    timeout: seconds,
                    pass_sudo_password: true,
                    input: None,
                },
                None,
            )
            .await?;
        Ok(output.code)
    }

    pub async fn execute(
        &self,
        invocation: Invocation,
        events: Option<&mpsc::Sender<String>>,
    ) -> Result<Output, BoxError> {
        let deadline = Duration::from_secs(invocation.timeout + 9);
        timeout(deadline, self.execute_inner(invocation, events)).await?
    }

    async fn execute_inner(
        &self,
        call: Invocation,
        events: Option<&mpsc::Sender<String>>,
    ) -> Result<Output, BoxError> {
        let sources = call
            .file
            .files(&call.args)
            .iter()
            .map(|file| tokio::fs::read_to_string(self.0.join(file)));
        let mut script = futures_util::future::try_join_all(sources)
            .await?
            .join("\n");
        if call.file == Script::Metrics {
            script.push_str("\nimport json\nprint(json.dumps(history_metrics()))");
        }
        let crm_architecture = call.environment == Environment::Crm
            && call.file == Script::Files
            && call.args == ["crm", "magnat", "architecture", ""];
        // The photobank release directory is root-only. Never elevate editor writes.
        let photobank_read = call.environment == Environment::Dev
            && call.file == Script::Files
            && matches!(call.args.as_slice(), [env, name, action, _]
                if env == "dev" && name == "photobank"
                    && matches!(action.as_str(), "list" | "read" | "architecture"));
        let constrained_disk_measurement = call.file == Script::Inventory
            && call
                .args
                .first()
                .is_some_and(|group| group == call.environment.as_str())
            && call.args.get(1).is_some_and(|mode| {
                matches!(
                    mode.as_str(),
                    "storage" | "project-disks" | "delete-backups"
                )
            });
        let delete_release = call.file == Script::Containers
            && matches!(call.args.as_slice(), [env, _, action, _]
                if env == call.environment.as_str() && action == "delete-release");
        let runner = if constrained_disk_measurement {
            "sudo -S -p '' -- systemd-run --scope --quiet --property=CPUQuota=30% --property=CPUQuotaPeriodSec=20ms --property=IOWeight=10 -- env HOME=\"$HOME\" nice -n 10 python3"
        } else if matches!(call.file, Script::Publish | Script::PublicSite)
            || crm_architecture
            || photobank_read
            || delete_release
        {
            "sudo -S -p '' -- python3"
        } else {
            "python3"
        };
        let arguments = call
            .args
            .iter()
            .map(|arg| shell_quote(arg))
            .collect::<Vec<_>>()
            .join(" ");
        let command = format!(
            "timeout {}s {runner} -c {} {arguments}",
            call.timeout,
            shell_quote(&script)
        );
        let (session, password) = Self::connect(call.environment).await?;
        let mut channel = session.channel_open_session().await?;
        channel.exec(true, command).await?;
        if call.pass_sudo_password || photobank_read {
            channel.data_bytes(format!("{password}\n")).await?;
        } else if let Some(input) = call.input {
            channel.data_bytes(input).await?;
        }
        channel.eof().await?;

        let mut output = Vec::new();
        let mut code = None;
        let mut line_start = 0;
        while let Some(message) = channel.wait().await {
            match message {
                ChannelMsg::Data { data } => {
                    if output.len() + data.len() > MAX_OUTPUT {
                        return Err(invalid_data("SSH output limit exceeded").into());
                    }
                    let previous_end = output.len();
                    output.extend_from_slice(&data);
                    if let Some(sender) = events {
                        for (offset, _) in
                            data.iter().enumerate().filter(|(_, byte)| **byte == b'\n')
                        {
                            let end = previous_end + offset;
                            let _ = sender
                                .send(
                                    String::from_utf8_lossy(&output[line_start..end]).into_owned(),
                                )
                                .await;
                            line_start = end + 1;
                        }
                    }
                }
                ChannelMsg::ExitStatus { exit_status } => code = Some(exit_status),
                ChannelMsg::Failure | ChannelMsg::ExitSignal { .. } => {
                    return Err(invalid_data("SSH command failed").into());
                }
                ChannelMsg::Close => break,
                _ => {}
            }
        }
        let code = code.ok_or_else(|| invalid_data("missing SSH exit status"))?;
        if let Some(sender) = events.filter(|_| line_start < output.len()) {
            let _ = sender
                .send(String::from_utf8_lossy(&output[line_start..]).into_owned())
                .await;
        }
        Ok(Output {
            code,
            output: String::from_utf8_lossy(&output).into_owned(),
        })
    }
}

fn shell_quote(input: &str) -> String {
    format!("'{}'", input.replace('\'', "'\"'\"'"))
}

pub async fn run(
    State(app): State<App>,
    Json(call): Json<Invocation>,
) -> Result<Json<Output>, StatusCode> {
    // Destructive inventory operations must pass through the typed storage endpoint.
    if (call.file == Script::Inventory
        && call
            .args
            .get(1)
            .is_some_and(|mode| mode == "delete-backups"))
        || !(1..=90).contains(&call.timeout)
        || call.args.iter().any(|arg| arg.contains('\0'))
        || call.input.is_some()
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    app.remote
        .execute(call, None)
        .await
        .map(Json)
        .map_err(|_| unavailable("SSH operation unavailable"))
}
