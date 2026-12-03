import ctypes
import errno
import fcntl
import json
import os
import re
import shutil
import stat
import sys
from pathlib import Path


DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
ARCHIVE = re.compile(r'([a-z][a-z0-9]*(?:[-_][a-z0-9]+)*)-([a-z0-9_]{8})')


def archives(trash_fd):
    found = {}
    with os.scandir(trash_fd) as entries:
        for entry in entries:
            match = ARCHIVE.fullmatch(entry.name)
            if not match or not 2 <= len(match[1]) <= 48 or not entry.is_dir(follow_symlinks=False):
                continue
            try:
                folder = os.open(entry.name, DIRECTORY_FLAGS, dir_fd=trash_fd)
            except FileNotFoundError:
                continue
            try:
                names = os.listdir(folder)
                if names != [match[1]]:
                    continue
                if not stat.S_ISDIR(os.stat(match[1], dir_fd=folder, follow_symlinks=False).st_mode):
                    continue
                metadata = os.fstat(folder)
                found[entry.name] = {'id': entry.name, 'name': match[1], 'archivedAt': metadata.st_mtime}
            except FileNotFoundError:
                continue
            finally:
                os.close(folder)
    return found


def mount_paths():
    with open('/proc/self/mountinfo') as file:
        return [re.sub(r'\\([0-7]{3})', lambda match: chr(int(match[1], 8)), line.split()[4]) for line in file]


def restore(root_fd, trash_fd, entry):
    archive_id, name = entry['id'], entry['name']
    folder = os.open(archive_id, DIRECTORY_FLAGS, dir_fd=trash_fd)
    try:
        if not stat.S_ISDIR(os.stat(name, dir_fd=folder, follow_symlinks=False).st_mode):
            return 3
        # Linux renameat2 with RENAME_NOREPLACE prevents overwriting even an empty directory.
        rename = ctypes.CDLL(None, use_errno=True).renameat2
        rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
        if rename(folder, os.fsencode(name), root_fd, os.fsencode(name), 1) != 0:
            error = ctypes.get_errno()
            if error in (errno.EEXIST, errno.ENOTEMPTY):
                return 5
            if error == errno.ENOENT:
                return 3
            raise OSError(error, os.strerror(error))
    finally:
        os.close(folder)
    try:
        os.rmdir(archive_id, dir_fd=trash_fd)
    except OSError:
        pass  # The project has already been moved and an empty wrapper is ignored.
    return 0


def process(trash, trash_fd, root_fd, operation, selected):
    entries = archives(trash_fd)
    if operation == 'list':
        print(json.dumps(sorted(entries.values(), key=lambda entry: (-entry['archivedAt'], entry['id']))))
        return 0
    if operation not in {'restore', 'purge', 'empty', 'check-release'}:
        return 2
    if not selected or len(selected) != len(set(selected)) or not set(selected).issubset(entries):
        return 3
    if (operation in {'restore', 'purge'} and len(selected) != 1) or (operation == 'empty' and set(selected) != set(entries)):
        return 3
    if operation == 'restore':
        return restore(root_fd, trash_fd, entries[selected[0]])
    if not shutil.rmtree.avoids_symlink_attacks:
        return 1
    mounts = mount_paths()
    for entry in selected:
        location = str(trash / entry)
        if any(mount == location or mount.startswith(location + '/') for mount in mounts):
            return 4
    if operation == 'check-release':
        names = [entry['name'] for entry in entries.values()]
        live = set(os.listdir(root_fd))
        print(json.dumps([entries[entry]['name'] for entry in selected
                          if names.count(entries[entry]['name']) == 1 and entries[entry]['name'] not in live]))
        return 0
    for entry in selected:
        shutil.rmtree(entry, dir_fd=trash_fd)
    return 0


if __name__ == '__main__':
    operation, *selected = sys.argv[1:]
    root = Path.home() / 'dev-projects'
    trash = root / '.trash'
    try:
        root_fd = os.open(root, DIRECTORY_FLAGS)
        try:
            trash_fd = os.open('.trash', DIRECTORY_FLAGS, dir_fd=root_fd)
            try:
                fcntl.flock(trash_fd, fcntl.LOCK_SH if operation == 'list' else fcntl.LOCK_EX)
                sys.exit(process(trash, trash_fd, root_fd, operation, selected))
            finally:
                os.close(trash_fd)
        finally:
            os.close(root_fd)
    except FileNotFoundError:
        if operation == 'list':
            print('[]')
            sys.exit(0)
        sys.exit(3)
