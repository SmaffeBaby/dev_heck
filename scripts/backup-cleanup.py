"""Operations on backup entries from the private disk scan on the same VM."""
import fcntl
import hashlib
import json
import os
import re
import stat
from contextlib import ExitStack, contextmanager
from pathlib import Path


# The storage scanner also detects arbitrary *.bak files and system directories.
# Only allow one immediate child of a managed backup location.
BACKUP_ROOTS = {
    'dev': ('/var/lib/photobank-deploy/backups', '/var/lib/spief-connect-deploy/backups',
            '/srv/dev-check/backups', '/var/backups/voting', '/var/lib/alfrailexport-ci/backups'),
    'crm': ('/var/lib/magnat-deploy/backups',),
}
BACKUP_CACHE = Path('/run/dev-check-disk-metrics-v1')
BACKUP_VERSION = 2


def managed_backup(group, path):
    if not isinstance(path, str) or not path.isprintable() or path != str(Path(path)):
        return False
    parent, name = os.path.split(path)
    if name.endswith(('.tmp', '.lock', '.partial', '.part', '.pid', '.inprogress')):
        return False
    if not name or name.startswith('.') or name in {'current', 'latest', 'active', 'deploy.lock'}:
        return False
    return parent in BACKUP_ROOTS.get(group, ())


def backup_mounts():
    with open('/proc/self/mountinfo') as mounts:
        return {re.sub(r'\\([0-7]{3})', lambda m: chr(int(m[1], 8)), line.split()[4]) for line in mounts}


@contextmanager
def backup_parent(path):
    # Pin every parent, including the backup root. Never follow a symlink.
    with ExitStack() as stack:
        fd = None
        for part in Path(path).parent.parts:
            fd = os.open(part, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY, dir_fd=fd)
            stack.callback(os.close, fd)
        yield fd


def backup_manifest(parent, name, mounts, opened):
    # Keep only verified names and identities. Never recursively remove unseen files.
    records = {}
    def visit(fd, filename, relative):
        info = os.stat(filename, dir_fd=fd, follow_symlinks=False)
        directory = stat.S_ISDIR(info.st_mode)
        if not directory and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
            raise ValueError('unsupported file')
        identity = (info.st_dev, info.st_ino)
        if identity in opened:
            raise BlockingIOError()
        records[relative] = (*identity, info.st_ctime_ns, info.st_size, directory)
        if directory:
            child = os.open(filename, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            try:
                if os.fstat(child).st_ino != info.st_ino:
                    raise ValueError('directory changed')
                for entry in sorted(os.listdir(child)):
                    visit(child, entry, relative + '/' + entry)
            finally:
                os.close(child)

    if any(target == name or target.startswith(name + '/') for target in mounts):
        raise ValueError('mount point')
    visit(parent, name, name)
    return records


def backup_identity(group, path, size, records):
    fingerprint = hashlib.sha256()
    fingerprint.update(repr((group, path, size)).encode())
    for record in records.items():
        fingerprint.update(ascii(record).encode())
    return fingerprint.hexdigest()


def mark_backups(group, volumes):
    mounts = backup_mounts()
    for volume in volumes.values():
        if not volume or volume['partial']:
            continue
        for entry in volume['backups']:
            path = entry['path']
            if not managed_backup(group, path):
                continue
            try:
                with backup_parent(path) as parent:
                    records = backup_manifest(parent, path, mounts, set())
                entry['deleteId'] = backup_identity(group, path, entry['bytes'], records)
                entry['directory'] = records[path][-1]
                entry['fileCount'] = sum(not record[-1] for record in records.values())
            except (OSError, ValueError, RecursionError):
                continue
    return volumes


def open_backup_files():
    opened = set()
    for process in Path('/proc').iterdir():
        if not process.name.isdecimal():
            continue
        try:
            handles = list((process / 'fd').iterdir()) + [process / 'cwd', process / 'exe']
            for handle in handles:
                try:
                    info = handle.stat()
                    opened.add((info.st_dev, info.st_ino))
                except FileNotFoundError:
                    pass
        except (FileNotFoundError, ProcessLookupError):
            continue
    return opened


def remove_backup(parent, path, records):
    name = os.path.basename(path)
    info = os.stat(name, dir_fd=parent, follow_symlinks=False)
    device, inode, changed, size, directory = records[path]
    if (device, inode, changed, size) != (info.st_dev, info.st_ino, info.st_ctime_ns, info.st_size):
        raise ValueError('entry changed')
    if not directory:
        os.unlink(name, dir_fd=parent)
        return
    child = os.open(name, os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        if not os.path.samestat(info, os.fstat(child)):
            raise ValueError('directory changed')
        for filename in os.listdir(child):
            remove_backup(child, path + '/' + filename, records)
        if not os.path.samestat(info, os.stat(name, dir_fd=parent, follow_symlinks=False)):
            raise ValueError('directory changed')
    finally:
        os.close(child)
    os.rmdir(name, dir_fd=parent)


def delete_backup(group, entry, mounts, opened):
    path = entry['path']
    if not managed_backup(group, path):
        return 'protected'
    try:
        with ExitStack() as stack:
            parent = stack.enter_context(backup_parent(path))
            if path.startswith('/var/lib/'):
                lock_path = Path(path).parent.parent / 'deploy.lock'
            elif path.startswith('/srv/dev-check/'):
                lock_path = Path('/run/lock/dev-check-deploy.lock')
            else:
                lock_path = None
            if lock_path and lock_path.exists():
                fd = os.open(lock_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
                stack.callback(os.close, fd)
                if not stat.S_ISREG(os.fstat(fd).st_mode) or os.fstat(fd).st_uid != os.geteuid():
                    return 'protected'
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            # A deployment may keep a named reference to its rollback copy.
            for link in Path(path).parent.iterdir():
                if not link.is_symlink():
                    continue
                target = link.resolve()
                if target == Path(path) or Path(path) in target.parents:
                    return 'protected'
            records = backup_manifest(parent, path, mounts, opened)
            if backup_identity(group, path, entry['bytes'], records) != entry['deleteId']:
                return 'changed'
            remove_backup(parent, path, records)
            return 'deleted'
    except BlockingIOError:
        return 'busy'
    except (FileNotFoundError, ValueError, KeyError, RuntimeError):
        return 'changed'
    except OSError:
        return 'failed'


def delete_backups(group, ids, cache_dir):
    if (group not in BACKUP_ROOTS or not 1 <= len(ids) <= 200 or len(set(ids)) != len(ids)
            or any(not re.fullmatch('[a-f0-9]{64}', key) for key in ids)):
        raise ValueError('invalid selection')
    stale = dict.fromkeys(ids, 'changed')
    try:
        info = cache_dir.lstat()
        if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise PermissionError()
        with (cache_dir / 'scan.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            snapshot = cache_dir / 'storage.json'
            cached = json.loads(snapshot.read_text())
            if cached.get('backupVersion') != BACKUP_VERSION:
                return stale
            known = {item['deleteId']: item for volume in cached['value'].values()
                     if volume and not volume['partial'] for item in volume['backups'] if item.get('deleteId')}
            if not all(key in known for key in ids):
                return stale
            mounts = backup_mounts()
            opened = open_backup_files()
            snapshot.unlink()
            return {key: delete_backup(group, known[key], mounts, opened) for key in ids}
    except FileNotFoundError:
        return stale
    except BlockingIOError:
        return dict.fromkeys(ids, 'busy')
