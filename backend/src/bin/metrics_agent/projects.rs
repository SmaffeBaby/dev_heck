use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};

use tokio::fs;

use crate::{
    docker::Container,
    metrics_protocol::{ContainerLoad, GroupLoad, Load, ProjectLoad},
};

type Projects = BTreeMap<String, Vec<PathBuf>>;

// Keep deployment roots aligned with scripts/project-containers.py.
async fn project_roots(environment: &str, root: &Path) -> std::io::Result<Projects> {
    let mut projects = BTreeMap::new();
    if environment == "crm" {
        fs::metadata(root).await?;
        projects.insert("magnat".into(), vec![root.to_owned()]);
        return Ok(projects);
    }
    let mut entries = fs::read_dir(root).await?;
    while let Some(entry) = entries.next_entry().await? {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with('.') && entry.file_type().await?.is_dir() {
            let mut paths = vec![entry.path()];
            match name.as_str() {
                "photobank" => paths.push("/var/lib/photobank-deploy/releases".into()),
                "spief_connect" => paths.extend([
                    "/var/lib/spief-connect-deploy/releases".into(),
                    "/var/lib/spief-connect-supabase".into(),
                ]),
                _ => {}
            }
            projects.insert(name, paths);
        }
    }
    let deployment = Path::new("/srv/dev-check");
    if let Ok(target) = fs::read_link(deployment.join("current")).await
        && target.parent() == Some(Path::new("releases"))
        && let Some(name) = target.file_name()
        && name != ".."
        && name != "."
    {
        let release = deployment.join(target);
        if fs::symlink_metadata(&release)
            .await
            .is_ok_and(|metadata| metadata.is_dir())
            && fs::try_exists(release.join("package.json"))
                .await
                .unwrap_or(false)
        {
            projects.insert(
                "dev-check".into(),
                vec![release, deployment.join("supabase")],
            );
        }
    }
    Ok(projects)
}

fn summary<'a>(loads: impl Iterator<Item = &'a ContainerLoad> + Clone) -> Load {
    Load {
        ram_bytes: loads
            .clone()
            .map(|container| container.load.ram_bytes)
            .sum(),
        cpu_percent: loads
            .map(|container| container.load.cpu_percent)
            .sum::<Option<f64>>()
            .map(|cpu| round_percent(cpu)),
    }
}

fn round_percent(value: f64) -> f64 {
    (value.clamp(0.0, 100.0) * 100.0).round() / 100.0
}

pub async fn collect(
    environment: &str,
    root: &Path,
    rows: &[Container],
    loads: &BTreeMap<String, ContainerLoad>,
    total_memory: u64,
) -> std::io::Result<(BTreeMap<String, ProjectLoad>, BTreeMap<String, GroupLoad>)> {
    let roots = project_roots(environment, root).await?;
    Ok(group(&roots, rows, loads, total_memory))
}

fn group(
    roots: &Projects,
    rows: &[Container],
    loads: &BTreeMap<String, ContainerLoad>,
    total_memory: u64,
) -> (BTreeMap<String, ProjectLoad>, BTreeMap<String, GroupLoad>) {
    let mut projects = BTreeMap::new();
    let mut matched = BTreeSet::new();
    for (name, paths) in roots {
        let containers: BTreeMap<_, _> = rows
            .iter()
            .filter(|row| row.belongs_to(paths))
            .filter_map(|row| {
                let name = row.name()?;
                let load = loads.get(name)?;
                matched.insert(name);
                Some((name.to_owned(), load.clone()))
            })
            .collect();
        projects.insert(
            name.clone(),
            ProjectLoad {
                load: summary(containers.values()),
                containers,
            },
        );
    }
    let mut groups = BTreeMap::new();
    for (name, supabase) in [
        ("all", None),
        ("supabase", Some(true)),
        ("other", Some(false)),
    ] {
        let load = summary(
            matched
                .iter()
                .filter_map(|name| loads.get(*name))
                .filter(|load| supabase.is_none_or(|value| load.supabase == value)),
        );
        groups.insert(
            name.into(),
            GroupLoad {
                cpu_percent: load.cpu_percent,
                ram_percent: load
                    .ram_bytes
                    .filter(|_| total_memory > 0)
                    .map(|ram| round_percent(ram as f64 / total_memory as f64 * 100.0)),
            },
        );
    }
    (projects, groups)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_count_each_container_once_and_preserve_missing_metrics() {
        let roots = BTreeMap::from([
            ("demo".into(), vec!["/projects/demo".into()]),
            ("nested".into(), vec!["/projects/demo/nested".into()]),
        ]);
        let rows: Vec<Container> = serde_json::from_value(serde_json::json!([
            {"Id":"one","Names":["/demo-db"],"Image":"postgres","Labels":{
                "dev_check.project_path":"/projects/demo/nested"},"Mounts":[]},
            {"Id":"two","Names":["/demo-web"],"Image":"nginx","Labels":{
                "dev_check.project_path":"/projects/demo"},"Mounts":[]}
        ]))
        .unwrap();
        let loads = BTreeMap::from([
            (
                "demo-db".into(),
                ContainerLoad {
                    load: Load {
                        ram_bytes: Some(200),
                        cpu_percent: Some(15.0),
                    },
                    supabase: true,
                },
            ),
            (
                "demo-web".into(),
                ContainerLoad {
                    load: Load {
                        ram_bytes: Some(100),
                        cpu_percent: None,
                    },
                    supabase: false,
                },
            ),
        ]);
        let (projects, groups) = group(&roots, &rows, &loads, 1000);
        assert_eq!(projects["demo"].load.ram_bytes, Some(300));
        assert_eq!(projects["nested"].load.ram_bytes, Some(200));
        assert_eq!(groups["all"].ram_percent, Some(30.0));
        assert_eq!(groups["supabase"].ram_percent, Some(20.0));
        assert_eq!(groups["other"].ram_percent, Some(10.0));
        assert_eq!(groups["all"].cpu_percent, None);
        assert_eq!(groups["supabase"].cpu_percent, Some(15.0));
    }
}
