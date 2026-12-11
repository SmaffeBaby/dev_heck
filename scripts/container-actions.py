import fcntl
import itertools
import json
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path


STARTABLE = {'created', 'exited'}
STOPPABLE = {'running', 'restarting', 'paused'}
REBUILDABLE = STARTABLE | {'running'}
MAX_SELECTION = 128
COMPOSE_LABEL = 'com.docker.compose.'
DEPLOYMENT_ENV_FILES = {
    '/var/lib/spief-connect-deploy/releases': '/var/lib/spief-connect-deploy/production.env',
}


def emit(event, **details):
    print(json.dumps({'type': event, **details}), flush=True)


def docker(args, password=None, timeout=9, variables=()):
    command = ['docker', *args]
    if password is not None:
        # sudo accepts environment assignments before the command, not after "--".
        assignments = [f'{key}={value}' for key, value in variables]
        command = ['sudo', '-S', '-p', '', *(assignments or ['--']), *command]
    return subprocess.run(command, input=password or '', capture_output=True, text=True,
                          timeout=timeout, env={**os.environ, 'LC_ALL': 'C', **dict(variables)})


def compose_service(labels, roots):
    directory = labels.get(COMPOSE_LABEL + 'project.working_dir', '')
    files = labels.get(COMPOSE_LABEL + 'project.config_files', '').split(',')
    env_files = labels.get(COMPOSE_LABEL + 'project.environment_file', '')
    env_files = env_files.split(',') if env_files else []
    project = labels.get(COMPOSE_LABEL + 'project', '')
    service = labels.get(COMPOSE_LABEL + 'service', '')
    if (labels.get(COMPOSE_LABEL + 'oneoff', '').lower() == 'true'
            or not re.fullmatch(r'[a-z0-9][a-z0-9_-]*', project)
            or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]*', service)
            or not path_belongs_to_project(os.path.realpath(directory), roots)
            or not directory.startswith('/')
            or any(not file.startswith('/') or not path_belongs_to_project(os.path.realpath(file), roots)
                   for file in files)):
        return None
    for file in env_files:
        resolved = os.path.realpath(file)
        if not file.startswith('/') or not (
            path_belongs_to_project(resolved, roots)
            or any(path_belongs_to_project(os.path.realpath(directory), [release_root]) and resolved == allowed
                   for release_root, allowed in DEPLOYMENT_ENV_FILES.items() if release_root in roots)
        ):
            return None
    flags = ('--project-directory', directory, '--project-name', project,
             *itertools.chain.from_iterable(('--env-file', file) for file in env_files),
             *itertools.chain.from_iterable(('-f', file) for file in files))
    variables = ()
    release_dir = Path(os.path.realpath(directory))
    if (project == 'spief-connect-production' and str(release_dir.parent) in DEPLOYMENT_ENV_FILES
            and re.fullmatch(r'[a-f0-9]{40}', release_dir.name)):
        variables = (('SPIEF_RELEASE', release_dir.name),)
    return flags, service, variables


def compose_rebuild_args(flags, service, replicas):
    return ['compose', *flags, 'up', '--detach', '--build', '--no-deps', '--force-recreate',
            '--pull', 'never', '--scale', f'{service}={replicas}', '--', service]


def container_commands(container, replica_ids, password):
    docker_command = ['sudo', 'docker'] if password is not None else ['docker']
    commands = {action: shlex.join([*docker_command, action, container['id']]) for action in ('start', 'stop')}
    if container['compose']:
        flags, service, variables = container['compose']
        prefix = ['sudo'] if password is not None else []
        command = [*prefix, *(f'{key}={value}' for key, value in variables), 'docker']
        check = shlex.join([*command, 'compose', *flags, 'ps', '--all', '--quiet', service])
        rebuild = shlex.join([*command, *compose_rebuild_args(flags, service, len(replica_ids))])
        expected = shlex.quote('\n'.join(sorted(replica_ids)))
        commands['rebuild'] = (
            f'if ids=$({check}) && [ "$(printf \'%s\\n\' "$ids" | LC_ALL=C sort)" = {expected} ]; then\n'
            f'  {rebuild}\n'
            "else\n  printf '%s\\n' 'Состав сервиса Compose изменился или конфигурация недоступна.' >&2\n  false\nfi"
        )
    return commands


def managed_page(row, metadata, roots, environment):
    root = Path(roots[0])
    mounts = metadata['mounts']
    labels = metadata['labels']
    if (environment != 'dev' or labels.get(COMPOSE_LABEL + 'project') or row['Image'] != PUBLIC_SITE_IMAGE
            or labels.get('dev_check.project_path') != str(root)):
        return None
    if row['Names'] == f'dev-check-site.{root.name}' and labels.get('dev_check.public_site') == '1':
        actual = {(mount.get('Source'), mount.get('Destination'), not mount.get('RW'))
                  for mount in mounts if mount.get('Type') == 'bind'}
        expected = {(str(source), destination, readonly)
                    for source, destination, readonly in public_site_mounts(public_site_path(root.name))}
        if len(mounts) == len(expected) and actual == expected:
            return 'public'
    if (row['Names'] == f'dev-check-{root.name}'
            and len(mounts) == 1 and mounts[0].get('Type') == 'bind' and mounts[0].get('RW') is False
            and mounts[0].get('Source') == str(root / 'index.html')
            and mounts[0].get('Destination') == '/usr/share/nginx/html/index.html'):
        return 'legacy'
    return None


def project_containers(roots, password, environment, read_only=False):
    args = ['ps', '-a', '--no-trunc', '--format', '{{json .}}']
    for _ in range(2):
        used_password = None
        listing = docker(args)
        if listing.returncode:
            used_password = password
            listing = docker(args, used_password)
        if listing.returncode:
            raise RuntimeError('Docker недоступен.')
        rows = [json.loads(line) for line in listing.stdout.splitlines()]
        if not rows:
            return {}, used_password
        inspected = docker(['inspect', '--type', 'container', '--format', CONTAINER_METADATA_FORMAT + '\t{{json .State.StartedAt}}',
                            *(row['ID'] for row in rows)], used_password)
        if inspected.returncode:
            continue
        metadata = {entry['id']: entry for entry in parse_container_metadata(inspected.stdout).values()}
        containers = {}
        for row in sorted(rows, key=lambda row: row['Names']):
            entry = metadata.get(row['ID'])
            if not entry or not container_belongs_to_project(entry, roots):
                continue
            compose = None if read_only else compose_service(entry['labels'], roots)
            page = None if read_only else managed_page(row, entry, roots, environment)
            containers[row['ID']] = {
                'id': row['ID'], 'name': row['Names'], 'image': row['Image'], 'state': row['State'],
                'rebuildable': compose is not None or page is not None,
                'compose': compose, 'page': page, 'ports': entry['ports'],
                'composeProject': entry['labels'].get(COMPOSE_LABEL + 'project') or None,
                'startedAt': entry['startedAt'],
            }
        return containers, used_password
    raise RuntimeError('Список контейнеров изменился. Обновите список и повторите действие.')


def container_cpu(containers, password):
    running = [item['name'] for item in containers.values() if item['state'] == 'running']
    if not running:
        return {}
    try:
        stats = docker(['stats', '--no-stream', '--format', '{{.Name}}\t{{.CPUPerc}}', *running], password, timeout=6)
    except (OSError, subprocess.SubprocessError):
        return {}
    samples = {}
    for line in stats.stdout.splitlines():
        name, _, percent = line.partition('\t')
        if re.fullmatch(r'[0-9]+(?:\.[0-9]+)?%', percent):
            samples[name] = float(percent[:-1])
    return samples


def container_disk_bytes(containers, password):
    if not containers:
        return 0
    sizes = docker(['inspect', '--type', 'container', '--size', '--format', '{{.Id}}\t{{.Image}}\t{{json .SizeRw}}',
                    *containers], password, timeout=16)
    if sizes.returncode:
        raise RuntimeError('Размер контейнеров недоступен.')
    writable = {}
    image_ids = set()
    for line in sizes.stdout.splitlines():
        container_id, image_id, size = line.split('\t')
        writable[container_id] = int(size)
        image_ids.add(image_id)
    if writable.keys() != containers.keys() or any(size < 0 for size in writable.values()):
        raise RuntimeError('Размер контейнеров недоступен.')

    images = docker(['image', 'inspect', '--format', '{{.Id}}\t{{.Size}}', *sorted(image_ids)], password)
    if images.returncode:
        raise RuntimeError('Размер образов недоступен.')
    image_sizes = {}
    for line in images.stdout.splitlines():
        image_id, size = line.split('\t')
        image_sizes[image_id] = int(size)
    if image_sizes.keys() != image_ids or any(size < 0 for size in image_sizes.values()):
        raise RuntimeError('Размер образов недоступен.')
    return sum(writable.values()) + sum(image_sizes.values())


def change_container(container, action, password):
    container_id, name = container['id'], container['name']
    emit('working', id=container_id, name=name)
    error = None
    try:
        result = docker([action, container_id], password, timeout=75)
        if result.returncode:
            error = 'Docker отклонил команду.'
    except subprocess.TimeoutExpired:
        error = 'Docker не ответил вовремя.'

    emit('verifying', id=container_id, name=name)
    state = None
    try:
        checked = docker(['inspect', '--type', 'container', '--format', '{{json .State}}', container_id], password)
        if checked.returncode == 0:
            state = json.loads(checked.stdout)['Status']
    except subprocess.TimeoutExpired:
        pass

    desired = state in ({'running'} if action == 'start' else {'exited', 'dead'})
    if desired:
        emit('result', id=container_id, name=name, outcome='done', state=state)
        return True
    emit('result', id=container_id, name=name, outcome='failed', state=state,
         error=error or 'Контейнер не перешёл в ожидаемое состояние.')
    return False


def rebuild_page(container, root, password):
    if container['page'] == 'public':
        project = Path(root)
        site = public_site_path(project.name)
        try:
            with (site / 'project').open() as marker:
                fcntl.flock(marker, fcntl.LOCK_EX | fcntl.LOCK_NB)
                if marker.read().strip() != project.name:
                    return 'Опубликованная страница принадлежит другому проекту.'
                page = (site / 'index.html').read_bytes()
                options = public_site_container_options(project, site)
                return replace_page_container(container, options, password, lambda: public_site_responds(site, page))
        except BlockingIOError:
            return 'Для проекта уже выполняется публикация. Повторите попытку.'
        except OSError:
            return 'Подготовленная страница проекта недоступна.'

    source = Path(root) / 'index.html'
    if source.is_symlink() or not source.is_file():
        return 'Стартовая страница проекта недоступна.'
    bindings = container['ports'].get('80/tcp') or []
    port = bindings[0].get('HostPort', '') if len(bindings) == 1 and bindings[0].get('HostIp') == '172.29.250.3' else ''
    if container['state'] == 'running' and not re.fullmatch(r'[0-9]{1,5}', port):
        return 'Не удалось определить порт опубликованной страницы.'

    options = [
        '--restart', 'unless-stopped', '--label', f'dev_check.project_path={root}',
        '--publish', f'172.29.250.3:{port}:80',
        '--mount', f'type=bind,source={source},target=/usr/share/nginx/html/index.html,readonly',
        'nginx:alpine',
    ]
    return replace_page_container(container, options, password)


def replace_page_container(container, options, password, verify=None):
    old_id, name = container['id'], container['name']
    backup = f'{name}-previous-{old_id[:12]}'
    if docker(['rename', old_id, backup], password).returncode:
        return 'Docker не смог подготовить замену контейнера.'
    replacement = None
    stopped = False
    started = False
    try:
        created = docker(['create', '--name', name, *options], password, timeout=30)
        if created.returncode == 0 and re.fullmatch(r'[a-f0-9]{64}', created.stdout.strip()):
            replacement = created.stdout.strip()
            if container['state'] == 'running':
                stopped = docker(['stop', old_id], password, timeout=30).returncode == 0
            if stopped or container['state'] != 'running':
                started = docker(['start', replacement], password, timeout=30).returncode == 0
                if started and verify is not None:
                    started = verify()
    finally:
        if not started:
            if replacement:
                docker(['rm', '-f', replacement], password, timeout=30)
            docker(['rename', old_id, name], password)
            if stopped:
                docker(['start', old_id], password, timeout=30)
    if not started:
        return 'Docker не смог запустить новый контейнер страницы.'
    if docker(['rm', old_id], password).returncode:
        return 'Новый контейнер запущен, но предыдущий контейнер остался на сервере.'
    return None


def rebuild_containers(targets, root, password):
    groups = {}
    for container in targets:
        key = container['compose'] or container['id']
        groups.setdefault(key, []).append(container)

    failed = skipped = 0
    for group in groups.values():
        first = group[0]
        if any(not item['rebuildable'] or item['state'] not in REBUILDABLE for item in group):
            for item in group:
                emit('result', id=item['id'], name=item['name'], outcome='skipped', state=item['state'],
                     error='Пересборка сейчас недоступна для этого контейнера.')
                skipped += 1
            continue
        for item in group:
            emit('working', id=item['id'], name=item['name'])
        error = None
        try:
            if first['page']:
                error = rebuild_page(first, root, password)
            else:
                flags, service, variables = first['compose']
                compose = ['compose', *flags]
                existing = docker([*compose, 'ps', '--all', '--quiet', service], password, timeout=30, variables=variables)
                if existing.returncode:
                    error = 'Не удалось прочитать конфигурацию Docker Compose.'
                elif set(existing.stdout.split()) != {item['id'] for item in group}:
                    error = 'Выберите все контейнеры этого сервиса Compose и повторите операцию.'
                elif docker(compose_rebuild_args(flags, service, len(group)), password,
                            timeout=900, variables=variables).returncode:
                    error = 'Docker Compose не смог пересобрать сервис.'
        except subprocess.TimeoutExpired:
            error = 'Docker не ответил вовремя.'

        for item in group:
            emit('verifying', id=item['id'], name=item['name'])
            state = None
            item_error = error
            try:
                checked = docker(['inspect', '--type', 'container', '--format', '{{.Id}} {{json .State}}',
                                  item['name']], password)
                if checked.returncode == 0:
                    new_id, status = checked.stdout.strip().split(' ', 1)
                    details = json.loads(status)
                    state = details['Status']
                    if new_id != item['id'] and (state == 'running' or (item['state'] == 'exited'
                                                                       and state == 'exited' and details['ExitCode'] == 0)):
                        if not item_error:
                            emit('result', id=item['id'], name=item['name'], outcome='done', state=state)
                            continue
            except subprocess.TimeoutExpired:
                pass
            emit('result', id=item['id'], name=item['name'], outcome='failed', state=state,
                 error=item_error or 'Не удалось подтвердить запуск нового контейнера.')
            failed += 1
    return failed, skipped


def apply(roots, password, action, scope, selected, environment):
    emit('discovering')
    with (Path.home() / '.dev-check-container-actions.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            emit('error', error='На этом сервере уже выполняется операция с контейнерами.')
            return
        containers, used_password = project_containers(roots, password, environment)
        eligible = STARTABLE if action == 'start' else STOPPABLE
        if scope == 'selected' and any(item not in containers for item in selected):
            emit('error', error='Список контейнеров проекта изменился. Обновите список и повторите действие.')
            return
        targets = [container for container in containers.values()
                   if container['id'] in selected or (scope == 'all' and container['state'] in eligible)]
        emit('plan', containers=[{'id': item['id'], 'name': item['name']} for item in targets])
        if action == 'rebuild':
            failed, skipped = rebuild_containers(targets, roots[0], used_password)
            emit('complete', done=len(targets) - failed - skipped, skipped=skipped, failed=failed)
            return
        failed = 0
        skipped = 0
        for container in targets:
            if container['state'] not in eligible:
                emit('result', id=container['id'], name=container['name'], outcome='skipped', state=container['state'])
                skipped += 1
            elif not change_container(container, action, used_password):
                failed += 1
        emit('complete', done=len(targets) - failed - skipped, skipped=skipped, failed=failed)


def main():
    if len(sys.argv) < 4:
        return 2
    environment, name, action, *options = sys.argv[1:]
    release = dev_check_release(environment, name)
    if release is not None:
        if action not in ('list', 'disk-size', 'release-storage'):
            emit('error', error='Контейнеры продакшена управляются через развёртывание.')
            return 0
        path = release
    elif environment == 'dev' and re.fullmatch(r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*', name) and 2 <= len(name) <= 48:
        path = Path.home() / 'dev-projects' / name
        if not path.is_dir() or path.is_symlink() or path.parent.is_symlink():
            return 3
    elif environment == 'crm' and name == 'magnat':
        path = Path.home() / name
    else:
        return 3

    password = sys.stdin.readline()
    roots = project_roots(path)
    try:
        if action == 'release-storage' and not options:
            print(json.dumps(project_release_storage(path, roots, name, environment, password)))
            return 0
        if action == 'disk-size' and not options:
            containers, used_password = project_containers(roots, password, environment, read_only=True)
            print(json.dumps(container_disk_bytes(containers, used_password)))
            return 0
        if action == 'list' and not options:
            containers, used_password = project_containers(roots, password, environment, read_only=release is not None)
            cpu = container_cpu(containers, used_password)
            public_fields = ('id', 'name', 'image', 'state', 'rebuildable', 'ports', 'composeProject', 'startedAt')
            replicas = {}
            for item in containers.values():
                if item['compose']:
                    replicas.setdefault(item['compose'], []).append(item['id'])
            print(json.dumps([
                {**{key: item[key] for key in public_fields}, 'cpuPercent': cpu.get(item['name']),
                 **({'commands': container_commands(item, replicas.get(item['compose'], []), used_password),
                     'composeReplicas': len(replicas.get(item['compose'], [])) or None} if release is None else {})}
                for item in containers.values()
            ]), flush=True)
            return 0
        if action in ('start', 'stop', 'rebuild') and options:
            scope, *selected = options
            valid_selected = (scope == 'selected' and 1 <= len(selected) <= MAX_SELECTION
                              and len(set(selected)) == len(selected)
                              and all(re.fullmatch(r'[a-f0-9]{64}', item) for item in selected))
            if valid_selected or (scope == 'all' and not selected and action != 'rebuild'):
                apply(roots, password, action, scope, selected, environment)
                return 0
    except RuntimeError as error:
        if action in ('start', 'stop', 'rebuild'):
            emit('error', error=str(error))
            return 0
        return 1
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return 1
    return 2


if __name__ == '__main__':
    sys.exit(main())
