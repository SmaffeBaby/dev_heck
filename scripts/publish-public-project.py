import fcntl
import json
import os
import pwd
import re
import stat
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path


BASE = Path('/etc/dev-check-public')
CONFIG = BASE / 'Caddyfile'
SITES = PUBLIC_SITES
CADDY = 'dev-check-public-https'
NGINX_CONF = b'''server {
    listen unix:/run/publication/site.sock;
    server_name _;
    root /publication;
    location = / { try_files /index.html =404; }
    location = /index.html { try_files /index.html =404; }
    location / { return 404; }
}
'''
DOMAIN = 'app.devcheck.ru'
IP = '5.17.30.163'
HOST = '172.29.250.3'
RESERVED = {'dev-check', 'photobank', 'spief-connect'}
PROJECT = r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*'
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
MAX_BYTES = 64 * 1024


def run(*command, data=None, timeout=12):
    return subprocess.run(command, input=data, capture_output=True, check=True, timeout=timeout).stdout


def write_atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as file:
        temporary = Path(file.name)
        try:
            file.write(data)
            file.flush()
            temporary.chmod(0o644)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)


@contextmanager
def as_owner(user):
    original_gid = os.getegid()
    os.setegid(user.pw_gid)
    os.seteuid(user.pw_uid)
    try:
        yield
    finally:
        os.seteuid(0)
        os.setegid(original_gid)


def read_index(root, name, user):
    with as_owner(user):
        root_fd = os.open(root, DIRECTORY_FLAGS)
        try:
            project_fd = os.open(name, DIRECTORY_FLAGS, dir_fd=root_fd)
            try:
                fd = os.open('index.html', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=project_fd)
                with os.fdopen(fd, 'rb') as index:
                    if not stat.S_ISREG(os.fstat(index.fileno()).st_mode):
                        raise ValueError('Not a regular index.html')
                    page = index.read(MAX_BYTES + 1)
                    if len(page) > MAX_BYTES:
                        raise ValueError('index.html exceeds the preview limit')
                    return page
            finally:
                os.close(project_fd)
        finally:
            os.close(root_fd)


def route(hostname, slug, *, legacy=False):
    backend = f'reverse_proxy unix//etc/caddy/sites/{slug}/runtime/site.sock {{\n\t\t\theader_up -Cookie\n\t\t\theader_up -Authorization\n\t\t\theader_down -Set-Cookie\n\t\t}}'
    if legacy:
        backend = f'root * /etc/caddy/sites/{slug}\n\t\trewrite * /index.html\n\t\tfile_server'
    return f'''https://{hostname}:32777 {{
	bind {HOST}
	tls {{
		issuer acme https://acme-v02.api.letsencrypt.org/directory {{
			disable_tlsalpn_challenge
			alt_http_port 32778
		}}
	}}
	@page path / /index.html
	handle @page {{
		header {{
			Content-Security-Policy "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"
			X-Content-Type-Options nosniff
		}}
		{backend}
	}}
	handle {{
		respond 404
	}}
}}
'''


def verify(hostname, page):
    try:
        response = run('curl', '--noproxy', '*', '--silent', '--fail', '--max-time', '3',
                       '--connect-to', f'{hostname}:443:{HOST}:32777', f'https://{hostname}/', timeout=4)
        return response == page
    except subprocess.SubprocessError:
        return False


def container_command(root, name, site):
    container = f'dev-check-site.{name}'
    runtime = site / 'runtime'
    runtime.mkdir(exist_ok=True, mode=0o755)
    write_atomic(site / 'nginx.conf', NGINX_CONF)
    inspection = subprocess.run(
        ['docker', 'container', 'inspect', '--format', '{{json .}}', container],
        capture_output=True, check=False, timeout=8,
    )
    if inspection.returncode == 0:
        details = json.loads(inspection.stdout)
        labels = details['Config']['Labels'] or {}
        if labels.get('dev_check.project_path') != str(root / name) or labels.get('dev_check.public_site') != '1':
            raise ValueError('Container name is already in use')
        if not details['State']['Running']:
            run('docker', 'start', container, timeout=20)
        return details['Id'], False

    container_id = run(
        'docker', 'run', '-d', '--name', container, *public_site_container_options(root / name, site),
        timeout=25,
    ).decode().strip()
    return container_id, True


def check_container(site, page):
    if not public_site_responds(site, page):
        raise ValueError('Nginx did not serve the project page')


def create_project(root, user, name, site):
    if os.path.lexists(root / name):
        return 3
    marker = site / 'project'
    if marker.is_file() and marker.read_text().strip() != name:
        return 5
    site.mkdir(exist_ok=True, mode=0o755)
    write_atomic(marker, f'{name}\n'.encode())
    page = project_page(name)
    index = site / 'index.html'
    cached = index.read_bytes() if index.exists() else None
    container = None
    created = False
    result = 6
    try:
        write_atomic(index, page)
        container, created = container_command(root, name, site)
        check_container(site, page)
        with as_owner(user):
            result = create(root, name)
        return result
    except (OSError, ValueError, subprocess.SubprocessError):
        return 6
    finally:
        if result != 0:
            if container and created:
                run('docker', 'rm', '-f', container, timeout=20)
            if cached is None:
                index.unlink(missing_ok=True)
            else:
                write_atomic(index, cached)


def check_site_owner(name, hostname, site):
    marker = site / 'project'
    if marker.is_file():
        return 0 if marker.read_text().strip() == name else 5
    pattern = f'https://{hostname}:32777 {{'
    return 5 if pattern in CONFIG.read_text() else 0


def prepare_publication(root, user, name, hostname, site):
    try:
        read_index(root, name, user)
    except (OSError, ValueError):
        return 3
    return check_site_owner(name, hostname, site)


def verify_publication(root, user, name, hostname, site):
    result = prepare_publication(root, user, name, hostname, site)
    if result:
        return result
    marker = site / 'project'
    index = site / 'index.html'
    if not marker.is_file() or not index.is_file():
        return 6
    if not verify(hostname, index.read_bytes()):
        return 7
    write_atomic(site / 'published', b'')
    return 0


def publish(root, user, name, hostname, slug, site):
    try:
        page = read_index(root, name, user)
    except (OSError, ValueError):
        return 3
    try:
        dns = run('dig', '@8.8.8.8', '+time=2', '+tries=1', '+short', hostname, 'A', timeout=4)
        ipv6 = run('dig', '@8.8.8.8', '+time=2', '+tries=1', '+short', hostname, 'AAAA', timeout=4)
    except (OSError, subprocess.SubprocessError):
        return 4
    if dns.decode().split() != [IP] or ipv6.strip():
        return 4

    ownership = check_site_owner(name, hostname, site)
    if ownership:
        return ownership
    site.mkdir(exist_ok=True, mode=0o755)
    marker = site / 'project'
    pattern = f'https://{hostname}:32777 {{'
    original = CONFIG.read_bytes()
    if not marker.exists():
        write_atomic(marker, f'{name}\n'.encode())
    with marker.open() as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return publish_site(root, name, hostname, slug, site, original, pattern, page)


def publish_site(root, name, hostname, slug, site, original, pattern, page):
    index = site / 'index.html'
    cached = index.read_bytes() if index.exists() else None
    current_route = route(hostname, slug).encode()
    legacy_route = route(hostname, slug, legacy=True).encode()
    if current_route not in original and pattern.encode() in original and legacy_route not in original:
        return 5
    updated = (original.replace(legacy_route, current_route, 1) if legacy_route in original
               else original + b'\n' + current_route if current_route not in original
               else original)
    candidate = BASE / 'Caddyfile.dev-check-candidate'
    try:
        write_atomic(index, page)
        container_command(root, name, site)
        check_container(site, page)
        if updated != original:
            write_atomic(candidate, updated)
            run('docker', 'exec', CADDY, 'caddy', 'validate', '--config',
                '/etc/caddy/Caddyfile.dev-check-candidate', '--adapter', 'caddyfile')
            candidate.replace(CONFIG)
            run('docker', 'restart', CADDY, timeout=20)
    except (OSError, ValueError, subprocess.SubprocessError):
        if CONFIG.read_bytes() != original:
            write_atomic(CONFIG, original)
            run('docker', 'restart', CADDY, timeout=20)
        if cached is None:
            index.unlink(missing_ok=True)
        else:
            write_atomic(index, cached)
        return 6
    finally:
        candidate.unlink(missing_ok=True)

    for _ in range(9):
        if verify(hostname, page):
            write_atomic(site / 'published', b'')
            return 0
        time.sleep(2)
    return 7


def refresh_page(root, user, name, hostname, site):
    try:
        page = read_index(root, name, user)
    except (OSError, ValueError):
        return 3

    with (site / 'project').open() as marker:
        fcntl.flock(marker, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if marker.read().strip() != name:
            return 5
        index = site / 'index.html'
        cached = index.read_bytes() if index.exists() else None
        try:
            if page != cached:
                write_atomic(index, page)
            check_container(site, page)
            if (site / 'published').is_file() and not verify(hostname, page):
                raise ValueError('Caddy did not serve the refreshed page')
        except (OSError, ValueError, subprocess.SubprocessError):
            if page != cached:
                if cached is None:
                    index.unlink(missing_ok=True)
                else:
                    write_atomic(index, cached)
            return 6
        return 0


def read_publications(root):
    config = CONFIG.read_text() if CONFIG.is_file() else ''

    def verified_site(marker):
        name = marker.read_text().strip()
        index = marker.with_name('index.html')
        if not (root / name).is_dir() or not index.is_file():
            return None
        hostname = f'{marker.parent.name}.{DOMAIN}'
        if f'https://{hostname}:32777 {{' not in config:
            return None
        if marker.with_name('published').is_file():
            return name, f'https://{hostname}/'
        try:
            if verify(hostname, index.read_bytes()):
                return name, f'https://{hostname}/'
        except FileNotFoundError:
            pass  # The project was archived during the inventory read.
        return None

    with ThreadPoolExecutor(max_workers=8) as executor:
        projects = executor.map(verified_site, SITES.glob('*/project'))
        print(json.dumps(dict(item for item in projects if item is not None)))


def main(args):
    user = pwd.getpwnam(os.environ['SUDO_USER'])
    root = Path(user.pw_dir) / 'dev-projects'
    if args == ['list']:
        read_publications(root)
        return 0
    if len(args) != 2 or args[0] not in ('create', 'prepare', 'publish', 'verify', 'refresh', 'unpublish'):
        return 2
    operation, name = args
    if not 2 <= len(name) <= 48 or not re.fullmatch(PROJECT, name):
        return 2
    slug = name.replace('_', '-')
    if slug in RESERVED:
        return 0 if operation == 'unpublish' else 5
    if operation == 'unpublish' and not SITES.is_dir():
        return 0
    if root.is_symlink() or not root.is_dir():
        return 6
    SITES.mkdir(exist_ok=True, mode=0o755)
    site = SITES / slug
    with (BASE / '.publication.lock').open('a') as lock:
        flags = fcntl.LOCK_EX if operation == 'unpublish' else fcntl.LOCK_EX | fcntl.LOCK_NB
        fcntl.flock(lock, flags)
        if operation == 'unpublish':
            marker = site / 'project'
            if marker.is_file() and marker.read_text().strip() == name and not (root / name).exists():
                (site / 'index.html').unlink(missing_ok=True)
                (site / 'published').unlink(missing_ok=True)
            return 0
        if operation == 'create':
            return create_project(root, user, name, site)
        hostname = f'{slug}.{DOMAIN}'
        if operation == 'prepare':
            return prepare_publication(root, user, name, hostname, site)
        if operation == 'verify':
            return verify_publication(root, user, name, hostname, site)
        if operation == 'refresh':
            return refresh_page(root, user, name, hostname, site)
        return publish(root, user, name, hostname, slug, site)


try:
    sys.exit(main(sys.argv[1:]))
except BlockingIOError:
    sys.exit(8)
except (OSError, subprocess.SubprocessError, KeyError):
    sys.exit(6)
