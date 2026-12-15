use std::{sync::Arc, time::Duration};

use redis::{AsyncCommands, aio::ConnectionManager};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::{sync::Mutex, time::timeout};

const REDIS_TIMEOUT: Duration = Duration::from_millis(500);
const GENERATION_KEY: &str = "dev-check:v1:inventory:generation";

#[derive(Clone)]
pub struct Cache {
    client: redis::Client,
    connection: Arc<Mutex<Option<ConnectionManager>>>,
    pub inventory_refresh: Arc<Mutex<()>>,
}

#[derive(Deserialize, Serialize)]
pub struct Entry {
    pub collected_at: i64,
    pub value: Value,
}

impl Cache {
    pub fn new(url: &str) -> redis::RedisResult<Self> {
        Ok(Self {
            client: redis::Client::open(url)?,
            connection: Arc::default(),
            inventory_refresh: Arc::default(),
        })
    }

    async fn connection(&self) -> redis::RedisResult<ConnectionManager> {
        let mut current = self.connection.lock().await;
        if let Some(connection) = current.as_ref() {
            return Ok(connection.clone());
        }
        let connection = self.client.get_connection_manager().await?;
        *current = Some(connection.clone());
        Ok(connection)
    }

    pub async fn reachable(&self) -> bool {
        timeout(REDIS_TIMEOUT, async {
            let response: String = redis::cmd("PING")
                .query_async(&mut self.connection().await?)
                .await?;
            Ok::<_, redis::RedisError>(response == "PONG")
        })
        .await
        .is_ok_and(|result| result.unwrap_or(false))
    }

    pub async fn get(&self, key: &str) -> Option<Entry> {
        let body: Option<String> = timeout(REDIS_TIMEOUT, async {
            self.connection().await?.get(key).await
        })
        .await
        .ok()?
        .ok()?;
        serde_json::from_str(&body?).ok()
    }

    pub async fn generation(&self) -> Option<i64> {
        let value: Option<i64> = timeout(REDIS_TIMEOUT, async {
            self.connection().await?.get(GENERATION_KEY).await
        })
        .await
        .ok()?
        .ok()?;
        Some(value.unwrap_or_default())
    }

    pub async fn put(&self, key: &str, generation: i64, entry: &Entry, ttl: u64) {
        let Ok(payload) = serde_json::to_string(entry) else {
            return;
        };
        let _ = timeout(REDIS_TIMEOUT, async {
            redis::Script::new(
                "if (redis.call('GET', KEYS[1]) or '0') == ARGV[1] then \
                    return redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3]) \
                 end",
            )
            .key(GENERATION_KEY)
            .key(key)
            .arg(generation)
            .arg(payload)
            .arg(ttl)
            .invoke_async::<()>(&mut self.connection().await?)
            .await
        })
        .await;
    }

    pub async fn put_entry(&self, key: &str, entry: &Entry, ttl: u64) {
        let Ok(payload) = serde_json::to_string(entry) else {
            return;
        };
        let _ = timeout(REDIS_TIMEOUT, async {
            self.connection()
                .await?
                .set_ex::<_, _, ()>(key, payload, ttl)
                .await
        })
        .await;
    }

    pub async fn invalidate(&self, key: &str) -> Result<(), crate::BoxError> {
        timeout(REDIS_TIMEOUT, async {
            redis::pipe()
                .atomic()
                .incr(GENERATION_KEY, 1)
                .ignore()
                .del(key)
                .ignore()
                .query_async::<()>(&mut self.connection().await?)
                .await
        })
        .await??;
        Ok(())
    }
}
