import errno
import fcntl
import hashlib
import json
import os
import pwd
import re
import secrets
import stat
import sys
from contextlib import ExitStack


MAX_FILE = 256 * 1024
MAX_ENTRIES = 1000
DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
REGULAR = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
HIDDEN_NAMES = {'.git', '.ssh'}
TEMP_PREFIX = '.dev-check-edit-'


class FileError(Exception):
    pass


def segment(name, protected):
    if (not name or name in {'.', '..', *HIDDEN_NAMES} or name.startswith(TEMP_PREFIX)
            or (protected and (name == '.env' or name.startswith('.env.'))
                and name not in {'.env.example', '.env.sample', '.env.template'})
            or any(ord(char) < 32 or ord(char) == 127 for char in name)
            or '\\' in name or len(name.encode('utf-8')) > 255):
        raise FileError(4)
    return name


def file_release(environment, name):
    if environment != 'dev' or name not in PROJECT_DEPLOYMENT_ROOTS:
        return dev_check_release(environment, name)

    # Deployment switches current atomically. Pin this request to a single commit.
    releases = Path(PROJECT_DEPLOYMENT_ROOTS[name][0])
    target = (releases.parent / 'current').readlink()
    release = releases.parent / target
    if release.parent != releases or not re.fullmatch(r'[0-9a-f]{40}', release.name):
        raise FileError(4)
    return release


def project_directory(stack, environment, name, release, home_path):
    if release is not None:
        root = os.open(release, DIRECTORY)
        stack.callback(os.close, root)
        return root
    home = os.open(home_path, DIRECTORY)
    stack.callback(os.close, home)
    if environment == 'dev' and 2 <= len(name) <= 48 and re.fullmatch(r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*', name):
        base = os.open('dev-projects', DIRECTORY, dir_fd=home)
        stack.callback(os.close, base)
    elif environment == 'crm' and name == 'magnat':
        base = home
    else:
        raise FileError(3)
    root = os.open(name, DIRECTORY, dir_fd=base)
    stack.callback(os.close, root)
    return root


def mount_id(fd):
    with open(f'/proc/self/fdinfo/{fd}', encoding='ascii') as info:
        return next(line for line in info if line.startswith('mnt_id:'))


def child_directory(stack, parent, name, project_mount):
    child = os.open(name, DIRECTORY, dir_fd=parent)
    stack.callback(os.close, child)
    if mount_id(child) != project_mount:
        raise FileError(4)
    return child


def list_directory(directory, protected):
    entries = []
    with os.scandir(directory) as children:
        for entry in children:
            if entry.name.startswith('._'):  # AppleDouble metadata from macOS archives.
                continue
            try:
                name = segment(entry.name, protected)
                details = entry.stat(follow_symlinks=False)
            except (FileError, UnicodeError, FileNotFoundError):
                continue
            if stat.S_ISDIR(details.st_mode):
                kind = 'directory'
                access = os.R_OK | os.X_OK
            elif stat.S_ISREG(details.st_mode) and details.st_nlink == 1:
                kind = 'file'
                access = os.R_OK
            else:
                continue
            if not os.access(name, access, dir_fd=directory, effective_ids=True):
                continue
            entries.append({'name': name, 'kind': kind})
            if len(entries) > MAX_ENTRIES:
                raise FileError(7)
    return sorted(entries, key=lambda row: (row['kind'] != 'directory', row['name'].casefold()))


def read_text(directory, name, project_mount):
    entry = os.stat(name, dir_fd=directory, follow_symlinks=False)
    if not stat.S_ISREG(entry.st_mode) or entry.st_nlink != 1:
        raise FileError(4)
    fd = os.open(name, REGULAR, dir_fd=directory)
    with os.fdopen(fd, 'rb') as file:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_ino != entry.st_ino or mount_id(fd) != project_mount:
            raise FileError(4)
        data = file.read(MAX_FILE + 1)
    if len(data) > MAX_FILE or re.search(rb'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', data):
        raise FileError(7)
    try:
        return data.decode('utf-8'), hashlib.sha256(data).hexdigest(), info
    except UnicodeDecodeError:
        raise FileError(7) from None


def can_save(directory, original):
    return (original.st_uid == os.geteuid() and bool(original.st_mode & stat.S_IWUSR)
            and not original.st_mode & 0o7000
            and os.access('.', os.W_OK | os.X_OK, dir_fd=directory, effective_ids=True))


def save_text(directory, name, project_mount):
    raw = sys.stdin.buffer.read(MAX_FILE * 6 + 512)
    try:
        payload = json.loads(raw)
        data = payload['content'].encode('utf-8')
        revision = payload['revision']
    except (ValueError, KeyError, TypeError, AttributeError):
        raise FileError(4) from None
    if len(data) > MAX_FILE or re.search(rb'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', data):
        raise FileError(7)

    fcntl.flock(directory, fcntl.LOCK_EX)
    _, current_revision, original = read_text(directory, name, project_mount)
    if current_revision != revision:
        raise FileError(6)
    if not can_save(directory, original):
        raise FileError(5)
    temp_name = TEMP_PREFIX + secrets.token_hex(12)
    fd = os.open(temp_name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600, dir_fd=directory)
    try:
        with os.fdopen(fd, 'wb') as temporary:
            if os.fstat(fd).st_gid != original.st_gid:
                os.fchown(fd, -1, original.st_gid)
            os.fchmod(fd, stat.S_IMODE(original.st_mode))
            temporary.write(data)
            temporary.flush()
            os.fsync(fd)
        _, latest_revision, latest = read_text(directory, name, project_mount)
        if (latest_revision != revision or latest.st_ino != original.st_ino
                or latest.st_ctime_ns != original.st_ctime_ns):
            raise FileError(6)
        os.replace(temp_name, name, src_dir_fd=directory, dst_dir_fd=directory)
        os.fsync(directory)
    finally:
        try:
            os.unlink(temp_name, dir_fd=directory)
        except FileNotFoundError:
            pass
    return {'revision': hashlib.sha256(data).hexdigest()}


def main():
    environment, name, action, path = sys.argv[1:]
    if environment == 'dev' and name in PROJECT_DEPLOYMENT_ROOTS and action == 'save':
        raise FileError(5)
    release = file_release(environment, name)
    protected = environment == 'crm' or release is not None
    parts = [segment(part, protected) for part in path.split('/')] if path else []
    if action not in {'list', 'read', 'save', 'architecture'} or (action in {'read', 'save'} and not parts):
        raise FileError(4)
    if release is not None and action == 'save':
        raise FileError(5)
    home_path = os.path.expanduser('~')
    if os.geteuid() == 0 and (environment, name, action, path) == ('crm', 'magnat', 'architecture', ''):
        # sudo switches HOME to root, while the project lives in the SSH user's home.
        home_path = pwd.getpwnam(os.environ['SUDO_USER']).pw_dir
    with ExitStack() as stack:
        directory = project_directory(stack, environment, name, release, home_path)
        project_mount = mount_id(directory)
        for part in parts if action == 'list' else parts[:-1]:
            directory = child_directory(stack, directory, part, project_mount)
        if action == 'architecture':
            result = project_architecture(directory, project_mount, name)
        elif action == 'list':
            result = list_directory(directory, protected)
        elif action == 'read':
            content, revision, original = read_text(directory, parts[-1], project_mount)
            result = {'content': content, 'revision': revision, 'writable': release is None and can_save(directory, original)}
        else:
            result = save_text(directory, parts[-1], project_mount)
        print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except FileError as error:
        sys.exit(error.args[0])
    except FileNotFoundError:
        sys.exit(3)
    except PermissionError:
        sys.exit(5)
    except (NotADirectoryError, IsADirectoryError, UnicodeError):
        sys.exit(4)
    except OSError as error:
        if error.errno == errno.ELOOP:
            sys.exit(4)
        raise
