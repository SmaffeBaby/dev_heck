use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Memory {
    pub total_bytes: u64,
    pub used_bytes: u64,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Load {
    pub ram_bytes: Option<u64>,
    pub cpu_percent: Option<f64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ContainerLoad {
    #[serde(flatten)]
    pub load: Load,
    pub supabase: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProjectLoad {
    #[serde(flatten)]
    pub load: Load,
    pub containers: BTreeMap<String, ContainerLoad>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupLoad {
    pub cpu_percent: Option<f64>,
    pub ram_percent: Option<f64>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub environment: String,
    pub collected_at: i64,
    pub memory: Memory,
    pub cpu_percent: f64,
    pub containers: Option<BTreeMap<String, ContainerLoad>>,
    pub project_load: Option<BTreeMap<String, ProjectLoad>>,
    pub container_load: Option<BTreeMap<String, GroupLoad>>,
}
