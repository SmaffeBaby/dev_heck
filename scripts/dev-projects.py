import errno
import os
import re
import stat
import subprocess
import sys
import tempfile
from pathlib import Path


MAX_PREVIEW_BYTES = 64 * 1024
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
TEMPLATE = '''<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>__PROJECT__</title>
  <style>
    body { font: 16px system-ui, sans-serif; color: #18304c; background: #f0f5fa; margin: 0; }
    main { max-width: 640px; margin: 15vh auto; padding: 32px; }
    h1 { margin: 0 0 12px; font-size: clamp(32px, 8vw, 56px); overflow-wrap: anywhere; }
    p { margin: 0; }
  </style>
</head>
<body>
  <main><h1>__PROJECT__</h1><p>Стартовая страница проекта работает.</p></main>
</body>
</html>
'''


def create(root, name):
    target = root / name
    with tempfile.TemporaryDirectory(prefix='.dev-check-', dir=root) as directory:
        staging = Path(directory) / 'project'
        staging.mkdir(mode=0o755)
        with (staging / 'index.html').open('x', encoding='utf-8') as file:
            file.write(TEMPLATE.replace('__PROJECT__', name))
        os.chmod(staging / 'index.html', 0o644)
        result = subprocess.run(['mv', '-nT', '--', str(staging), str(target)], check=False)
        if os.path.lexists(target) and staging.exists():
            return 3
        return result.returncode


def preview(root, name):
    try:
        root_fd = os.open(root, DIRECTORY_FLAGS)
        try:
            project_fd = os.open(name, DIRECTORY_FLAGS, dir_fd=root_fd)
            try:
                fd = os.open('index.html', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=project_fd)
                with os.fdopen(fd, 'rb') as file:
                    metadata = os.fstat(file.fileno())
                    if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > MAX_PREVIEW_BYTES:
                        return 4
                    content = file.read(MAX_PREVIEW_BYTES + 1)
                    if len(content) > MAX_PREVIEW_BYTES:
                        return 4
            finally:
                os.close(project_fd)
        finally:
            os.close(root_fd)
    except (FileNotFoundError, NotADirectoryError):
        return 4
    except OSError as error:
        if error.errno == errno.ELOOP:
            return 4
        raise
    sys.stdout.buffer.write(content)
    return 0


def archive(root, name):
    source = root / name
    try:
        original = source.lstat()
    except FileNotFoundError:
        return 4
    if not stat.S_ISDIR(original.st_mode):
        return 4

    password = sys.stdin.readline()
    docker = ['docker']
    running = subprocess.run([*docker, 'ps', '-q'], capture_output=True, text=True, timeout=5)
    if running.returncode:
        docker = ['sudo', '-S', '-p', '', '--', 'docker']
        running = subprocess.run([*docker, 'ps', '-q'], input=password, capture_output=True, text=True, timeout=5)
    if running.returncode:
        return 6
    if ids := running.stdout.split():
        checked = subprocess.run([*docker, 'inspect', '--format', CONTAINER_METADATA_FORMAT, *ids],
                                 input=password, capture_output=True, text=True, timeout=5)
        if checked.returncode:
            return 6
        roots = project_roots(source)
        if any(container_belongs_to_project(container, roots)
               for container in parse_container_metadata(checked.stdout).values()):
            return 5

    trash = root / '.trash'
    trash.mkdir(mode=0o700, exist_ok=True)
    if not stat.S_ISDIR(trash.lstat().st_mode):
        return 1
    current = source.lstat()
    if (original.st_dev, original.st_ino) != (current.st_dev, current.st_ino):
        return 4
    destination = Path(tempfile.mkdtemp(prefix=f'{name}-', dir=trash))
    try:
        os.rename(source, destination / name)
    except OSError:
        destination.rmdir()
        raise
    return 0


if len(sys.argv) != 3:
    sys.exit(2)
operation, name = sys.argv[1:]
if not 2 <= len(name) <= 48 or not re.fullmatch(r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*', name):
    sys.exit(2)
root = Path.home() / 'dev-projects'
if root.is_symlink() or not root.is_dir():
    sys.exit(1)
if operation == 'create':
    sys.exit(create(root, name))
if operation == 'preview':
    sys.exit(preview(root, name))
if operation == 'archive':
    sys.exit(archive(root, name))
sys.exit(2)
