use std::{
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Arc,
};

use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use openssl::{
    rand::rand_bytes,
    sha::sha256,
    symm::{Cipher, decrypt_aead, encrypt_aead},
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::{fs, io::AsyncWriteExt};

use crate::{App, BoxError, invalid_data, setting, unavailable};

#[derive(Clone)]
pub struct Store(Arc<PathBuf>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scope {
    user_id: String,
    origin: String,
    client_id: Option<String>,
}

#[derive(Deserialize)]
pub struct Change {
    #[serde(flatten)]
    scope: Scope,
    value: Value,
}

impl Scope {
    fn valid(&self) -> bool {
        !self.user_id.is_empty()
            && self.user_id.len() <= 255
            && self.origin.len() <= 2048
            && self.client_id.as_ref().is_none_or(|id| id.len() <= 255)
    }

    fn file(&self, dir: &Path) -> PathBuf {
        let values = match self.client_id.as_deref() {
            Some(id) => json!([self.user_id, self.origin, id]),
            None => json!([self.user_id, self.origin]),
        };
        let scope = hex(&sha256(values.to_string().as_bytes()));
        dir.join(match self.client_id {
            Some(_) => format!("account-{scope}"),
            None => scope,
        })
    }
}

impl Store {
    pub fn from_env() -> Self {
        Self(Arc::new(
            setting("GITHUB_APP_STORE")
                .unwrap_or_else(|| ".data/github".into())
                .into(),
        ))
    }

    async fn key(&self) -> Result<Vec<u8>, BoxError> {
        let path = self.0.join("key");
        match fs::read(&path).await {
            Ok(key) => Ok(key),
            Err(error) if error.kind() == ErrorKind::NotFound => {
                let mut key = [0; 32];
                rand_bytes(&mut key)?;
                self.write(&path, &key, false).await?;
                Ok(fs::read(path).await?)
            }
            Err(error) => Err(error.into()),
        }
    }

    async fn read(&self, scope: Scope) -> Result<Option<Value>, BoxError> {
        let path = scope.file(&self.0);
        let encrypted = match fs::read_to_string(&path).await {
            Ok(value) => URL_SAFE_NO_PAD.decode(value)?,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        if encrypted.len() < 28 {
            return Err(invalid_data("invalid GitHub store data").into());
        }
        let key = self.key().await?;
        let plaintext = decrypt_aead(
            Cipher::aes_256_gcm(),
            &key,
            Some(&encrypted[..12]),
            context(&path)?,
            &encrypted[28..],
            &encrypted[12..28],
        )?;
        let value: Value = serde_json::from_slice(&plaintext)?;
        if scope.client_id.is_some() {
            return Ok(value.get("account").cloned());
        }
        Ok(Some(value))
    }

    async fn save(&self, change: Change) -> Result<(), BoxError> {
        let path = change.scope.file(&self.0);
        let key = self.key().await?;
        let mut nonce = [0; 12];
        let mut tag = [0; 16];
        rand_bytes(&mut nonce)?;
        let replace = change.scope.client_id.is_some();
        let value = if replace {
            json!({"account": change.value})
        } else {
            change.value
        };
        let ciphertext = encrypt_aead(
            Cipher::aes_256_gcm(),
            &key,
            Some(&nonce),
            context(&path)?,
            &serde_json::to_vec(&value)?,
            &mut tag,
        )?;
        let encrypted = [nonce.as_slice(), tag.as_slice(), ciphertext.as_slice()].concat();
        self.write(&path, URL_SAFE_NO_PAD.encode(encrypted).as_bytes(), replace)
            .await
    }

    async fn write(&self, path: &Path, body: &[u8], replace: bool) -> Result<(), BoxError> {
        let mut directories = fs::DirBuilder::new();
        directories.recursive(true);
        #[cfg(unix)]
        directories.mode(0o700);
        directories.create(self.0.as_ref()).await?;
        let mut random = [0; 12];
        rand_bytes(&mut random)?;
        let mut temporary = path.as_os_str().to_os_string();
        temporary.push(format!(".{}.tmp", hex(&random)));
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        options.mode(0o600);
        let mut file = options.open(&temporary).await?;
        let result = async {
            file.write_all(body).await?;
            file.sync_all().await?;
            if replace {
                fs::rename(&temporary, path).await
            } else {
                match fs::hard_link(&temporary, path).await {
                    Err(error) if error.kind() == ErrorKind::AlreadyExists => Ok(()),
                    result => result,
                }
            }
        }
        .await;
        drop(file);
        let _ = fs::remove_file(&temporary).await;
        Ok(result?)
    }
}

fn context(path: &Path) -> Result<&[u8], BoxError> {
    Ok(path
        .to_str()
        .ok_or_else(|| invalid_data("invalid GitHub store path"))?
        .as_bytes())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|value| format!("{value:02x}")).collect()
}

pub async fn key(State(app): State<App>) -> Result<Json<String>, StatusCode> {
    app.github_store
        .key()
        .await
        .map(|key| Json(URL_SAFE_NO_PAD.encode(key)))
        .map_err(unavailable)
}

pub async fn read(
    State(app): State<App>,
    Json(scope): Json<Scope>,
) -> Result<Json<Value>, StatusCode> {
    if !scope.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let value = app.github_store.read(scope).await.map_err(unavailable)?;
    Ok(Json(match value {
        Some(value) => json!({"exists":true,"value":value}),
        None => json!({"exists":false}),
    }))
}

pub async fn write(
    State(app): State<App>,
    Json(change): Json<Change>,
) -> Result<Json<()>, StatusCode> {
    if !change.scope.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    app.github_store
        .save(change)
        .await
        .map(Json)
        .map_err(unavailable)
}
