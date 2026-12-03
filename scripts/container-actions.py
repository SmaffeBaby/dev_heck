import fcntl
import json
import os
import re
import subprocess
import sys
from pathlib import Path


STARTABLE = {'created', 'exited'}
STOPPABLE = {'running', 'restarting', 'paused'}
MAX_SELECTION = 128


def emit(event, **details):
    print(json.dumps({'type': event, **details}), flush=True)


def docker(args, password=None, timeout=9):
    command = ['docker', *args]
    if password is not None:
        command = ['sudo', '-S', '-p', '', '--', *command]
    return subprocess.run(command, input=password or '', capture_output=True, text=True,
                          timeout=timeout, env={**os.environ, 'LC_ALL': 'C'})


def project_containers(roots, password):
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
        inspected = docker(['inspect', '--type', 'container', '--format', CONTAINER_METADATA_FORMAT,
                            *(row['ID'] for row in rows)], used_password)
        if inspected.returncode:
            continue
        metadata = {entry['id']: entry for entry in parse_container_metadata(inspected.stdout).values()}
        return {
            row['ID']: {'id': row['ID'], 'name': row['Names'], 'image': row['Image'], 'state': row['State']}
            for row in sorted(rows, key=lambda row: row['Names'])
            if row['ID'] in metadata and container_belongs_to_project(metadata[row['ID']], roots)
        }, used_password
    raise RuntimeError('Список контейнеров изменился. Обновите список и повторите действие.')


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


def apply(roots, password, action, scope, selected):
    emit('discovering')
    with (Path.home() / '.dev-check-container-actions.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            emit('error', error='На этом сервере уже выполняется операция с контейнерами.')
            return
        containers, used_password = project_containers(roots, password)
        eligible = STARTABLE if action == 'start' else STOPPABLE
        if scope == 'selected' and any(item not in containers for item in selected):
            emit('error', error='Список контейнеров проекта изменился. Обновите список и повторите действие.')
            return
        targets = [container for container in containers.values()
                   if container['id'] in selected or (scope == 'all' and container['state'] in eligible)]
        emit('plan', containers=[{'id': item['id'], 'name': item['name']} for item in targets])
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
    if environment == 'dev' and re.fullmatch(r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*', name) and 2 <= len(name) <= 48:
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
        if action == 'list' and not options:
            containers, _ = project_containers(roots, password)
            print(json.dumps(list(containers.values())), flush=True)
            return 0
        if action in ('start', 'stop') and options:
            scope, *selected = options
            valid_selected = (scope == 'selected' and 1 <= len(selected) <= MAX_SELECTION
                              and len(set(selected)) == len(selected)
                              and all(re.fullmatch(r'[a-f0-9]{64}', item) for item in selected))
            if (scope == 'all' and not selected) or valid_selected:
                apply(roots, password, action, scope, selected)
                return 0
    except RuntimeError as error:
        if action in ('start', 'stop'):
            emit('error', error=str(error))
            return 0
        return 1
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return 1
    return 2


if __name__ == '__main__':
    sys.exit(main())
