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
        container_id, name, labels, ports, mounts, *state = (json.loads(field) for field in line.split('\t'))
        name = name.lstrip('/')
        containers[name] = {'id': container_id, 'labels': labels or {}, 'ports': ports or {},
                            'mounts': mounts or [], 'startedAt': state[0] if state else None}
        if len(state) > 1:
            containers[name]['pid'] = state[1]
    return containers


def measure_container_disks(ids, docker):
    if not ids:
        return {}, {}
    sizes = docker(['inspect', '--type', 'container', '--size', '--format',
                    '{{.Id}}\t{{.Image}}\t{{json .SizeRw}}', *sorted(ids)], 16)
    if sizes.returncode:
        raise RuntimeError('Размер контейнеров недоступен.')
    containers = {}
    for line in sizes.stdout.splitlines():
        container_id, image_id, size = line.split('\t')
        containers[container_id] = (image_id, int(size))
    if containers.keys() != set(ids) or any(size < 0 for _, size in containers.values()):
        raise RuntimeError('Размер контейнеров недоступен.')

    image_ids = {image_id for image_id, _ in containers.values()}
    images = docker(['image', 'inspect', '--format', '{{.Id}}\t{{.Size}}', *sorted(image_ids)], 9)
    if images.returncode:
        raise RuntimeError('Размер образов недоступен.')
    image_sizes = {}
    for line in images.stdout.splitlines():
        image_id, size = line.split('\t')
        image_sizes[image_id] = int(size)
    if image_sizes.keys() != image_ids or any(size < 0 for size in image_sizes.values()):
        raise RuntimeError('Размер образов недоступен.')
    return containers, image_sizes


def total_container_disk(ids, containers, image_sizes):
    sizes = [containers[container_id] for container_id in ids]
    return sum(size for _, size in sizes) + sum(image_sizes[image] for image in {image for image, _ in sizes})
