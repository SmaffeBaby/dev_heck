import fcntl
import os
import shutil
import stat
import sys


class ReleaseBlocked(Exception):
    pass


def release_root(environment, project):
    if (environment, project) == ('dev', 'dev-check'):
        return DEV_CHECK_RELEASES
    if (environment, project) == ('crm', 'magnat'):
        return MAGNAT_DEPLOYMENT / 'revisions'
    if environment == 'dev' and project in PROJECT_DEPLOYMENT_ROOTS:
        return Path(PROJECT_DEPLOYMENT_ROOTS[project][0])
    raise ReleaseBlocked('Проект не поддерживает удаление релизов.')


def delete_releases(environment, project, versions):
    if ((environment, project) not in RELEASE_REPOSITORIES or not versions or len(set(versions)) != len(versions)
            or any(not re.fullmatch(r'[0-9a-f]{40}', version) for version in versions)):
        raise ReleaseBlocked('Некорректный идентификатор релиза.')
    root = release_root(environment, project)
    if root.resolve(strict=True) != root:
        raise ReleaseBlocked('Путь к релизам изменился.')
    lock_path = Path('/run/lock/dev-check-deploy.lock') if root == DEV_CHECK_RELEASES else root.parent / 'deploy.lock'
    # Share the deployer's lock and read the active pointer again under that lock.
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CREAT
    with os.fdopen(os.open(lock_path, flags, 0o600), 'rb') as lock:
        info = os.fstat(lock.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid():
            raise ReleaseBlocked('Не удалось проверить блокировку развёртывания.')
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        folders, current = read_release_state(root, None, environment == 'crm')
        if current not in folders:
            raise ReleaseBlocked('Не удалось определить активный релиз. Удаление отменено.')
        rollback = rollback_release(folders, current)
        usage = release_usage(root, None)
        tags = release_image_tags(project, environment, folders, None)
        # Validate the entire selection before removing any tags or directories.
        for version in versions:
            target = root / version
            if target.is_symlink() or (target.exists() and not target.is_dir()):
                raise ReleaseBlocked('Недопустимый каталог релиза.')
            references = tags.get(version, {})
            if not references and version not in folders:
                raise ReleaseBlocked('Релиз уже отсутствует. Обновите список.')
            reason = release_protection(version, current, rollback, usage, references)
            if reason:
                raise ReleaseBlocked(f'{version[:10]} · {reason}. Удаление отменено.')

        references = [ref for version in versions for ref in tags.get(version, {})]
        if references:
            release_docker(['image', 'rm', '--no-prune', *references])
        for version in versions:
            if version in folders:
                shutil.rmtree(root / version)


if __name__ == '__main__':
    try:
        environment, project, action, selection = sys.argv[1:]
        if action != 'delete-release' or os.geteuid() != 0:
            sys.exit(2)
        delete_releases(environment, project, selection.split(','))
        print(json.dumps({'deleted': True}))
    except ReleaseBlocked as error:
        print(json.dumps({'error': str(error)}, ensure_ascii=False))
    except BlockingIOError:
        print(json.dumps({'error': 'Идёт развёртывание или удаление. Повторите позже.'}, ensure_ascii=False))
    except (OSError, RuntimeError, ValueError, TypeError, subprocess.SubprocessError):
        print(json.dumps({'error': 'Удаление могло выполниться частично. Проверьте обновлённый список релизов.'}, ensure_ascii=False))
