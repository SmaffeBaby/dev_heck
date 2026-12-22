use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Component, Path, PathBuf},
    time::{Duration, Instant},
};

use serde::Deserialize;
use tokio::fs;

use crate::metrics_protocol::{ContainerLoad, Load};

type Error = Box<dyn std::error::Error + Send + Sync>;

const CGROUP_ROOT: &str = "/sys/fs/cgroup";
const DOCKER_URL: &str = "http://localhost";

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
pub struct Container {
    pub id: String,
    names: Vec<String>,
    image: String,
    labels: Option<BTreeMap<String, String>>,
    mounts: Option<Vec<Mount>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Mount {
    #[serde(rename = "Type")]
    kind: String,
    source: String,
}

impl Container {
    pub fn name(&self) -> Option<&str> {
        self.names.first().map(|name| name.trim_start_matches('/'))
    }

    fn label(&self, key: &str) -> &str {
        self.labels
            .as_ref()
            .and_then(|labels| labels.get(key))
            .map(String::as_str)
            .unwrap_or_default()
    }

    fn official_supabase(&self) -> bool {
        let image = self.image.to_ascii_lowercase();
        image.starts_with("supabase/") || image.contains("/supabase/")
    }

    fn supabase(&self, groups: &HashSet<&str>) -> bool {
        let has_supabase = |text: &str| {
            text.split(['-', '_', '.'])
                .any(|part| part.eq_ignore_ascii_case("supabase"))
        };
        let group = self.label("com.docker.compose.project");
        let service = self.label("com.docker.compose.service");
        self.official_supabase()
            || self.name().is_some_and(has_supabase)
            || has_supabase(group)
            || (groups.contains(group)
                && matches!(
                    service,
                    "auth"
                        | "db"
                        | "rest"
                        | "realtime"
                        | "storage"
                        | "studio"
                        | "meta"
                        | "imgproxy"
                        | "api-gw"
                        | "kong"
                        | "gateway"
                        | "functions"
                        | "edge-functions"
                        | "analytics"
                        | "vector"
                        | "pooler"
                        | "supavisor"
                        | "inbucket"
                ))
    }

    pub fn belongs_to(&self, roots: &[PathBuf]) -> bool {
        let locations = [
            self.label("com.docker.compose.project.working_dir"),
            self.label("dev_check.project_path"),
        ];
        locations
            .into_iter()
            .chain(
                self.mounts
                    .iter()
                    .flatten()
                    .filter(|mount| mount.kind == "bind")
                    .map(|mount| mount.source.as_str()),
            )
            .filter(|location| !location.is_empty())
            .any(|location| {
                roots
                    .iter()
                    .any(|root| Path::new(location).starts_with(root))
            })
    }
}

pub struct Docker {
    client: reqwest::Client,
    previous: HashMap<String, Counter>,
    paths: HashMap<String, PathBuf>,
}

struct Counter {
    usage_usec: u64,
    sampled_at: Instant,
}

impl Docker {
    pub fn new(socket: PathBuf) -> Result<Self, Error> {
        Ok(Self {
            client: reqwest::Client::builder()
                .unix_socket(socket)
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(3))
                .build()?,
            previous: HashMap::new(),
            paths: HashMap::new(),
        })
    }

    async fn get<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<T, Error> {
        Ok(self
            .client
            .get(format!("{DOCKER_URL}{path}"))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?)
    }

    async fn cgroup_path(&self, id: &str) -> Option<PathBuf> {
        if id.len() != 64 || !id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return None;
        }
        let root = Path::new(CGROUP_ROOT);
        for path in [
            root.join("system.slice").join(format!("docker-{id}.scope")),
            root.join("docker").join(id),
        ] {
            if fs::try_exists(path.join("cpu.stat")).await.unwrap_or(false) {
                return Some(path);
            }
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "PascalCase")]
        struct Inspection {
            state: ContainerState,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "PascalCase")]
        struct ContainerState {
            pid: u32,
        }
        let inspection: Inspection = self.get(&format!("/containers/{id}/json")).await.ok()?;
        if inspection.state.pid == 0 {
            return None;
        }
        let cgroups = fs::read_to_string(format!("/proc/{}/cgroup", inspection.state.pid))
            .await
            .ok()?;
        let relative = Path::new(cgroups.lines().find_map(|line| line.strip_prefix("0::/"))?);
        let scope = format!("docker-{id}.scope");
        if relative
            .components()
            .any(|component| !matches!(component, Component::Normal(_)))
            || !relative.components().any(|component| {
                component.as_os_str() == id || component.as_os_str() == scope.as_str()
            })
        {
            return None;
        }
        Some(root.join(relative))
    }

    pub async fn collect(
        &mut self,
        cores: usize,
    ) -> Result<(Vec<Container>, BTreeMap<String, ContainerLoad>), Error> {
        let rows: Vec<Container> = self.get("/containers/json").await?;
        let active: HashSet<_> = rows.iter().map(|row| row.id.as_str()).collect();
        self.paths.retain(|id, _| active.contains(id.as_str()));
        self.previous.retain(|id, _| active.contains(id.as_str()));
        let groups: HashSet<_> = rows
            .iter()
            .filter(|row| row.official_supabase())
            .map(|row| row.label("com.docker.compose.project"))
            .filter(|group| !group.is_empty())
            .collect();
        let mut loads = BTreeMap::new();
        for row in &rows {
            let Some(name) = row.name() else { continue };
            let path = match self.paths.get(&row.id) {
                Some(path) if fs::try_exists(path.join("cpu.stat")).await.unwrap_or(false) => {
                    Some(path.clone())
                }
                _ => self.cgroup_path(&row.id).await,
            };
            let load = if let Some(path) = path {
                self.paths.insert(row.id.clone(), path.clone());
                self.read_cgroup(&row.id, &path, cores).await
            } else {
                self.previous.remove(&row.id);
                Load::default()
            };
            loads.insert(
                name.to_owned(),
                ContainerLoad {
                    load,
                    supabase: row.supabase(&groups),
                },
            );
        }
        Ok((rows, loads))
    }

    async fn read_cgroup(&mut self, id: &str, path: &Path, cores: usize) -> Load {
        let (cpu, memory, memory_stat) = tokio::join!(
            fs::read_to_string(path.join("cpu.stat")),
            fs::read_to_string(path.join("memory.current")),
            fs::read_to_string(path.join("memory.stat")),
        );
        let cpu_percent = match cpu.ok().and_then(|text| field(&text, "usage_usec")) {
            Some(usage_usec) => {
                let counter = Counter {
                    usage_usec,
                    sampled_at: Instant::now(),
                };
                let previous = self.previous.insert(
                    id.to_owned(),
                    Counter {
                        usage_usec,
                        sampled_at: counter.sampled_at,
                    },
                );
                previous.and_then(|previous| cpu_percent(previous, counter, cores))
            }
            None => {
                self.previous.remove(id);
                None
            }
        };
        let ram_bytes = memory
            .ok()
            .and_then(|text| text.trim().parse::<u64>().ok())
            .zip(
                memory_stat
                    .ok()
                    .and_then(|text| field(&text, "inactive_file")),
            )
            .map(|(memory, inactive)| {
                if inactive < memory {
                    memory - inactive
                } else {
                    memory
                }
            });
        Load {
            ram_bytes,
            cpu_percent,
        }
    }
}

fn field(text: &str, key: &str) -> Option<u64> {
    text.lines().find_map(|line| {
        let (name, value) = line.split_once(' ')?;
        (name == key).then(|| value.trim().parse().ok()).flatten()
    })
}

fn cpu_percent(previous: Counter, current: Counter, cores: usize) -> Option<f64> {
    let delta = current.usage_usec.checked_sub(previous.usage_usec)?;
    let elapsed = current
        .sampled_at
        .checked_duration_since(previous.sampled_at)?
        .as_secs_f64();
    if elapsed == 0.0 || cores == 0 {
        return None;
    }
    Some((delta as f64 / 1_000_000.0 / elapsed / cores as f64 * 100.0).clamp(0.0, 100.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_is_normalized_to_vm_capacity_and_resets_are_unknown() {
        let started = Instant::now();
        let previous = || Counter {
            usage_usec: 1_000_000,
            sampled_at: started,
        };
        let current = |usage_usec| Counter {
            usage_usec,
            sampled_at: started + Duration::from_secs(2),
        };
        assert_eq!(cpu_percent(previous(), current(5_000_000), 4), Some(50.0));
        assert_eq!(cpu_percent(previous(), current(1), 4), None);
    }

    #[test]
    fn classifies_supabase_compose_services_and_matches_path_boundaries() {
        let row: Container = serde_json::from_value(serde_json::json!({
            "Id": "id",
            "Names": ["/demo-db"],
            "Image": "postgres:17",
            "Labels": {
                "com.docker.compose.project": "demo",
                "com.docker.compose.service": "db",
                "com.docker.compose.project.working_dir": "/projects/demo-extra"
            },
            "Mounts": null
        }))
        .unwrap();
        assert!(row.supabase(&HashSet::from(["demo"])));
        assert!(!row.supabase(&HashSet::new()));
        assert!(!row.belongs_to(&["/projects/demo".into()]));
        assert!(row.belongs_to(&["/projects/demo-extra".into()]));
    }
}
