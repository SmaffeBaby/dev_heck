import os
import re
import subprocess
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path


BACKUP_DIRS = {'backup', 'backups', '.backup', '.backups', 'dump', 'dumps'}
BACKUP_WORD = re.compile(r'(?:^|[._-])(?:backups?|dumps?)(?:[._-]|$)', re.I)
BACKUP_SUFFIX = re.compile(r'\.(?:bak|backup|dump)(?:\.(?:gz|xz|zst|bz2))?$|\.sql\.(?:gz|xz|zst|bz2)$', re.I)
ARCHIVE_SUFFIX = re.compile(r'\.(?:sql|tar|tgz|zip|7z|gz|xz|zst|bz2)$', re.I)
DOCKER_STORAGE = {
    'volumes': 'dockerVolumes',
    'overlay2': 'dockerImages', 'overlayfs': 'dockerImages', 'image': 'dockerImages',
    'containers': 'dockerContainers',
    'buildkit': 'dockerCache',
}
BACKUP_LIMIT = 200
BACKUP_EXCLUDED = {'node_modules', '.git', '.cache', 'site-packages'}


def storage_relative(path, parent):
    prefix = parent.rstrip('/') + '/'
    return path[len(prefix):] if path.startswith(prefix) else None


def storage_backup(path, is_directory):
    # List the project's archives separately, never the entire backup repository.
    if path == '/var/backups/voting':
        return None
    if path.startswith('/var/backups/voting/'):
        return '/var/backups/voting/' + path.split('/')[4]
    parts = path.split('/')
    directories = parts if is_directory else parts[:-1]
    for index, name in enumerate(directories):
        if name.lower() in BACKUP_DIRS and index + 1 < len(parts):
            # One entry per immediate archive or directory inside a backup location.
            return '/'.join(parts[:index + 2])
    name = parts[-1]
    if not is_directory and (BACKUP_SUFFIX.search(name) or (BACKUP_WORD.search(name) and ARCHIVE_SUFFIX.search(name))):
        return path
    return None


def backup_project(path, projects):
    if path.startswith('/var/backups/voting/'):
        return 'voting'
    archive = path.rsplit('/', 1)[-1].lower()
    exact = [name for name in projects.values() if name.lower() == archive]
    if len(exact) == 1:
        return exact[0]
    matches = [
        name for name in projects.values()
        if re.search(r'(?:^|[._-])' + re.escape(name.lower()) + r'(?:[._-]|$)', archive)
    ]
    return matches[0] if len(matches) == 1 else None


def storage_category(path, is_directory, projects, project_root, docker_root, trash):
    docker_path = storage_relative(path, docker_root)
    if path == docker_root or docker_path is not None:
        return DOCKER_STORAGE.get((docker_path or '').split('/', 1)[0], 'dockerOther'), None, None
    if path == '/var/lib/containerd' or storage_relative(path, '/var/lib/containerd') is not None:
        return 'dockerImages', None, None
    if trash and (path == trash or storage_relative(path, trash) is not None):
        return 'trash', None, None

    project_path = project_root if project_root in projects else None
    relative = storage_relative(path, project_root)
    if project_path is None and relative:
        candidate = project_root + '/' + relative.split('/', 1)[0]
        if candidate in projects:
            project_path = candidate
    project = projects.get(project_path) if project_path and (
        path == project_path or storage_relative(path, project_path) is not None
    ) else None

    # Dependency caches and installed packages can contain test dumps and sample archives.
    if not BACKUP_EXCLUDED.intersection(path.split('/')) and not path.startswith(('/usr/', '/lib/', '/snap/')):
        backup = storage_backup(path, is_directory)
        if backup is not None:
            return 'backups', project, backup
    if project:
        return 'project', project, None
    if path == '/var/log' or path.startswith('/var/log/'):
        return 'logs', None, None
    if path.startswith(('/home/', '/root/')) or path in {'/home', '/root'}:
        return 'users', None, None
    if path.split('/')[1] in {'boot', 'etc', 'lib', 'lib64', 'opt', 'snap', 'usr', 'var'}:
        return 'system', None, None
    return 'other', None, None


def storage_mounts():
    with open('/proc/self/mountinfo') as file:
        return [
            (fields[2], re.sub(r'\\([0-7]{3})', lambda match: chr(int(match[1], 8)), fields[4]))
            for fields in map(str.split, file)
        ]


def find_literal(path):
    return re.sub(r'([\\?*\[])', r'\\\1', path)


def storage_docker_root(password):
    command = ['docker', 'info', '--format', '{{.DockerRootDir}}']
    for elevated in (False, True):
        try:
            prefix = ['sudo', '-S', '-p', '', '--'] if elevated else []
            result = subprocess.run([*prefix, *command], input=password if elevated else '', capture_output=True,
                                    text=True, errors='replace', timeout=2)
            path = result.stdout.strip()
            if result.returncode == 0 and path.startswith('/') and '\n' not in path:
                return os.path.realpath(path)
        except (OSError, subprocess.TimeoutExpired):
            pass
    return '/var/lib/docker'


def storage_records(stream):
    remaining = b''
    while chunk := stream.read1(65536):
        *records, remaining = (remaining + chunk).split(b'\0')
        for record in records:
            yield record.split(b'\t', 5)


def measure_image_layers(path, device, nested, password, timeout_seconds):
    args = ['sh', '-c', '''
        [ -d "$1" ] || exit 0
        [ "$(stat -c %d -- "$1")" = "$2" ] || exit 0
        path=$1
        timeout_seconds=$3
        shift 3
        exec timeout --kill-after=1s "$timeout_seconds" nice -n 15 du -x -B1 -0 --max-depth=1 "$@" -- "$path"
    ''', 'storage', path, str(device), str(timeout_seconds), *['--exclude=' + find_literal(target) for target in nested]]
    for elevated in (True, False):
        prefix = ['sudo', '-S', '-p', '', '--'] if elevated else []
        result = subprocess.run([*prefix, *args], input=password.encode() if elevated else b'',
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        children = 0
        for record in result.stdout.split(b'\0'):
            size, _, name = record.partition(b'\t')
            if size.isdigit():
                if os.fsdecode(name) == path:
                    return int(size), result.returncode == 0
                children += int(size)
        if result.returncode == 0 or children or result.returncode in {124, 137}:
            return children, result.returncode == 0
    return 0, False


def scan_storage(path, mounts, projects, project_root, docker_root, trash, swap_files, password, pool, timeout_seconds):
    device = os.stat(path).st_dev
    device_bytes = str(device).encode('ascii')
    device_id = f'{os.major(device)}:{os.minor(device)}'
    nested = [target for mount_device, target in mounts
              if mount_device == device_id and storage_relative(target, path)]
    layers = [location for location in (docker_root + '/overlay2', docker_root + '/overlayfs', '/var/lib/containerd')
              if storage_relative(location, path) and not any(
                  target != path and storage_relative(target, path) and (
                      location == target or storage_relative(location, target)
                  ) for _, target in mounts
              )]
    measurements = [pool.submit(measure_image_layers, layer, device, nested, password, timeout_seconds) for layer in layers]
    args = ['timeout', '--kill-after=1s', str(timeout_seconds), 'nice', '-n', '10', 'find', path, '-xdev']
    if nested or layers:
        tests = [argument for target in [*nested, *layers] for argument in ('-path', find_literal(target), '-o')]
        args.extend(['(', *tests[:-1], ')', '-prune', '-o'])
    args.extend(['-printf', '%D\t%i\t%n\t%y\t%b\t%p\\0'])
    groups = Counter()
    backups = Counter()
    known_projects = {}
    seen_links = set()

    @lru_cache(maxsize=16384)
    def directory_category(name):
        return storage_category(name, True, projects, project_root, docker_root, trash)

    def classify(name, kind):
        if kind == b'd':
            return directory_category(name)
        if name in swap_files:
            return 'swap', None, None
        parent, _, filename = name.rpartition('/')
        category, project, backup = directory_category(parent or '/')
        if kind == b'f' and not category.startswith('docker') and category != 'trash' and backup is None:
            if parent == '/var/backups/voting' or parent.rsplit('/', 1)[-1].lower() in BACKUP_DIRS or BACKUP_SUFFIX.search(filename) or (
                ARCHIVE_SUFFIX.search(filename) and BACKUP_WORD.search(filename)
            ):
                return storage_category(name, False, projects, project_root, docker_root, trash)
        return category, project, backup

    for elevated in (True, False):
        prefix = ['sudo', '-S', '-p', '', '--'] if elevated else []
        with subprocess.Popen([*prefix, *args], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL) as process:
            if elevated:
                try:
                    process.stdin.write(password.encode())
                    process.stdin.close()
                except BrokenPipeError:
                    pass
            else:
                process.stdin.close()
            scanned = False
            for record_device, inode, links, kind, blocks, name in storage_records(process.stdout):
                if record_device != device_bytes:
                    continue
                scanned = True
                size = int(blocks) * 512
                if not size:
                    continue
                if kind != b'd' and links != b'1':
                    if inode in seen_links:
                        continue
                    seen_links.add(inode)
                category, project, backup = classify(os.fsdecode(name), kind)
                groups[category, project if category == 'project' else None] += size
                if backup is not None:
                    backups[backup] += size
                    if project:
                        known_projects[backup] = project
            complete = process.wait() == 0
        if scanned:
            for measurement in measurements:
                layer_bytes, layer_complete = measurement.result()
                if layer_bytes:
                    groups['dockerImages', None] += layer_bytes
                complete = complete and layer_complete
            return {
                'partial': not complete,
                'entries': [{'category': category, 'project': project, 'bytes': size}
                            for (category, project), size in groups.most_common()],
                'backupCount': len(backups),
                'backups': [{'path': name, 'project': known_projects.get(name) or backup_project(name, projects), 'bytes': size}
                            for name, size in backups.most_common(BACKUP_LIMIT)],
            }
    return None


def storage_inventory(disks, project_paths, root, password, constrained=False):
    if not disks:
        return {}
    project_root = str(root)
    projects = {str(path): path.name for path in project_paths if path.name.lower() not in BACKUP_DIRS}
    trash = str(Path(root) / '.trash') if root not in project_paths else None
    try:
        mounts = storage_mounts()
        docker_root = storage_docker_root(password)
    except OSError:
        return {}
    swap_files = set()
    try:
        with open('/proc/swaps') as file:
            next(file, None)
            swap_files = {fields[0] for fields in map(str.split, file) if fields[1] == 'file'}
    except OSError:
        pass

    timeout_seconds = 180 if constrained else 24

    def scan(disk):
        path = disk['path']
        try:
            return path, scan_storage(path, mounts, projects, project_root, docker_root, trash, swap_files, password, layers, timeout_seconds)
        except (OSError, ValueError):
            return path, None

    layer_workers = 1 if constrained else 3
    disk_workers = 1 if constrained else min(4, len(disks))
    with ThreadPoolExecutor(max_workers=layer_workers) as layers, ThreadPoolExecutor(max_workers=disk_workers) as pool:
        return dict(pool.map(scan, disks))
