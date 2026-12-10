import json
from pathlib import Path


DEV_CHECK_ROOT = Path('/srv/dev-check')
DEV_CHECK_RELEASES = DEV_CHECK_ROOT / 'releases'


def dev_check_release(environment, name):
    if (environment, name) != ('dev', 'dev-check'):
        return None
    try:
        target = (DEV_CHECK_ROOT / 'current').readlink()
        if not target.is_absolute() and target.parent == Path('releases') and target.name not in {'', '.', '..'}:
            release = DEV_CHECK_ROOT / target
            if not release.is_symlink() and (release / 'package.json').is_file():
                return release
    except (FileNotFoundError, PermissionError):
        pass
    return None


PROJECT_DEPLOYMENT_ROOTS = {
    'photobank': ['/var/lib/photobank-deploy/releases'],
    'spief_connect': ['/var/lib/spief-connect-deploy/releases', '/var/lib/spief-connect-supabase'],
}
CONTAINER_METADATA_FORMAT = (
    '{{json .Id}}\t{{json .Name}}\t{{json .Config.Labels}}\t'
    '{{json .NetworkSettings.Ports}}\t{{json .Mounts}}'
)


def project_roots(path):
    if path.parent == DEV_CHECK_RELEASES:
        return [str(path), str(DEV_CHECK_ROOT / 'supabase')]
    return [str(path), *PROJECT_DEPLOYMENT_ROOTS.get(path.name, [])]


def path_belongs_to_project(path, roots):
    return any(path == root or path.startswith(root + '/') for root in roots)


def container_belongs_to_project(container, roots):
    labels = container['labels']
    locations = [labels.get('com.docker.compose.project.working_dir', ''), labels.get('dev_check.project_path', '')]
    locations.extend(mount.get('Source', '') for mount in container['mounts'] if mount.get('Type') == 'bind')
    return any(path_belongs_to_project(location, roots) for location in locations)


def parse_container_metadata(output):
    containers = {}
    for line in output.splitlines():
        container_id, name, labels, ports, mounts, *started = (json.loads(field) for field in line.split('\t'))
        containers[name.lstrip('/')] = {'id': container_id, 'labels': labels or {}, 'ports': ports or {},
                                        'mounts': mounts or [], 'startedAt': started[0] if started else None}
    return containers
