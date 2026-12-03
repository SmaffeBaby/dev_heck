import fcntl
import hashlib
import json
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


HOST = '192.168.10.250'
UPSTREAM = '172.29.250.3'
CONFIG = '/home/magnat/magnat/deploy/windows-server/Caddyfile'
MOUNTED_CONFIG = '/etc/caddy/Caddyfile'
PROXY = 'magnat-password-proxy-1'


PROJECT = r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*'
PORTS_START = '# BEGIN dev_check HTTPS ports'
PORTS_END = '# END dev_check HTTPS ports'


def port_routes(projects):
    lines = [PORTS_START, 'route {']
    for name, (port, upstream_port) in sorted(projects.items()):
        matcher = f'@dev_check_port_{port}'
        marker = f'\t# project {name} {port}'
        if upstream_port != port:
            marker += f' {upstream_port}'
        lines.extend([
            marker,
            f'\t{matcher} expression `{{http.request.hostport}} == "{HOST}:{port}"`',
            f'\thandle {matcher} {{',
            '\t\theader {',
            "\t\t\tContent-Security-Policy \"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\"",
            '\t\t\tX-Content-Type-Options nosniff',
            '\t\t}',
            f'\t\treverse_proxy {UPSTREAM}:{upstream_port} {{',
            '\t\t\theader_up -Cookie',
            '\t\t\theader_up -Authorization',
            '\t\t\theader_down -Set-Cookie',
            '\t\t}',
            '\t}',
        ])
    # Windows forwards HTTPS ports to the same TLS listener. Only registered ports serve a project.
    lines.extend([
        f'\t@dev_check_other_port expression `{{http.request.hostport}} != "{HOST}" && {{http.request.hostport}} != "{HOST}:443"`',
        '\trespond @dev_check_other_port 404',
        '}',
        PORTS_END,
    ])
    return lines


def publication_section(original):
    lines = original.splitlines(keepends=True)
    sites = [index for index, line in enumerate(lines) if line.rstrip() == f'https://{HOST} {{']
    if len(sites) != 1:
        raise ValueError('Ожидался один основной HTTPS-блок')
    start = sites[0] + 1
    end = next((index for index in range(start, len(lines)) if lines[index].rstrip() == '}'), None)
    if end is None:
        raise ValueError('Не найдена закрывающая скобка HTTPS-блока')
    fallback = [index for index in range(start, end) if lines[index].strip() == 'reverse_proxy app:3000']
    if len(fallback) != 1:
        raise ValueError('Ожидалась одна строка reverse_proxy app:3000 в HTTPS-блоке')
    first = last = fallback[0]
    indent = lines[first][:-len(lines[first].lstrip())]
    newline = '\r\n' if lines[first].endswith('\r\n') else '\n'
    markers = [index for index, line in enumerate(lines) if line.strip() in (PORTS_START, PORTS_END)]
    projects = {}
    if markers:
        if len(markers) != 2 or not start <= markers[0] < markers[1] < end:
            raise ValueError('Блок HTTPS-портов находится вне основного сайта')
        first, last = markers[0], markers[1] + 1
        for line in lines[first:last]:
            marker = re.fullmatch(rf'# project ({PROJECT}) ([0-9]{{1,5}})(?: ([0-9]{{1,5}}))?', line.strip())
            if marker:
                projects[marker[1]] = (int(marker[2]), int(marker[3] or marker[2]))
        existing = [line.strip() for line in lines[first:last]]
        if existing != [line.strip() for line in port_routes(projects)]:
            raise ValueError('Блок HTTPS-портов изменён вручную')
    return lines, first, last, indent, newline, projects


def build_candidate(original, name, upstream_port):
    lines, first, last, indent, newline, projects = publication_section(original)
    port, previous_upstream = projects.get(name, (upstream_port, upstream_port))
    if any(other_name != name and other_port == port for other_name, (other_port, _) in projects.items()):
        raise ValueError('HTTPS-порт уже назначен другому проекту')
    projects[name] = (port, upstream_port)
    lines[first:last] = [indent + line + newline for line in port_routes(projects)]
    if previous_upstream != upstream_port:
        legacy = legacy_route_span(lines, name, previous_upstream)
        if legacy:
            for index in range(*legacy):
                lines[index] = lines[index].replace(f'{UPSTREAM}:{previous_upstream} {{', f'{UPSTREAM}:{upstream_port} {{')
    return ''.join(lines), port


def run(*command, data=None, capture=False):
    return subprocess.run(
        command, input=data, check=True, timeout=9,
        stdout=subprocess.PIPE if capture else None,
    ).stdout


def docker(*command, data=None, capture=False):
    return run('docker', *command, data=data, capture=capture)


def verify_route(port, expected, ca, *, public=False):
    if read_route(port, ca, public=public) != expected:
        raise ValueError('Ответ через Caddy отличается от страницы контейнера')


def read_route(port, ca, *, public=False, status_only=False):
    address = f'https://{HOST}:{port}/' if public else f'https://{HOST}/'
    host_header = [] if public else ['--header', f'Host: {HOST}:{port}']
    output = ['--output', '/dev/null', '--write-out', '%{http_code}'] if status_only else ['--fail']
    return run(
        'curl', '--silent', '--show-error', '--max-time', '8', '--connect-timeout', '3',
        '--cacert', '/dev/stdin', *output, *host_header, address, data=ca, capture=True,
    )


def verify_public_port(port, page, ca):
    try:
        verify_route(port, page, ca, public=True)
    except (ValueError, subprocess.SubprocessError):
        return 9
    return 0


def published_ports(projects):
    if not projects:
        return {}
    ca = docker('exec', PROXY, 'cat', '/data/caddy/pki/authorities/local/root.crt', capture=True)

    def available(port):
        try:
            page = read_route(port, ca)
            return verify_public_port(port, page, ca) == 0
        except subprocess.CalledProcessError:
            # A stopped container keeps its publication as long as Windows still forwards the HTTPS port.
            try:
                status = read_route(port, ca, status_only=True)
                return status in (b'502', b'503', b'504') and read_route(port, ca, public=True, status_only=True) == status
            except subprocess.SubprocessError:
                return False
        except subprocess.SubprocessError:
            return False

    with ThreadPoolExecutor(max_workers=8) as pool:
        return {name: port for (name, port), ready in zip(projects.items(), pool.map(available, projects.values())) if ready}


def legacy_route_span(lines, name, port):
    route = f'/dev-projects/{name}/'
    expected = [
        f'redir {route.rstrip("/")} {route} 308',
        f'handle_path {route}* {{',
        'header {',
        "Content-Security-Policy \"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'\"",
        'X-Content-Type-Options "nosniff"',
        '}',
        f'reverse_proxy {UPSTREAM}:{port} {{',
        'header_up -Cookie',
        'header_up -Authorization',
        'header_down -Set-Cookie',
        '}',
        '}',
    ]
    for index, line in enumerate(lines):
        if line.strip() == expected[0]:
            end = index + len(expected)
            if [entry.strip() for entry in lines[index:end]] == expected:
                return index, end
            return


def release_ports(requested):
    config = Path(CONFIG)
    with open('/run/dev-check-project-publication.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        original = config.read_bytes()
        lines, first, last, indent, newline, projects = publication_section(original.decode())
        if any(name not in projects or projects[name][0] != port for name, port in requested.items()):
            return 5
        if docker('exec', PROXY, 'cat', MOUNTED_CONFIG, capture=True) != original:
            return 5
        removed = {name: projects.pop(name)[1] for name in requested}
        lines[first:last] = [indent + line + newline for line in port_routes(projects)]
        for name, upstream_port in removed.items():
            legacy = legacy_route_span(lines, name, upstream_port)
            if legacy:
                del lines[legacy[0]:legacy[1]]
        candidate = ''.join(lines).encode()
        docker('exec', '-i', PROXY, 'caddy', 'validate', '--config', '-',
               '--adapter', 'caddyfile', data=candidate)
        if config.read_bytes() != original:
            return 5
        backup = run('mktemp', CONFIG + '.before-dev-check-release.XXXXXXXX', capture=True).decode().strip()
        run('cp', '-p', CONFIG, backup)
        reload_command = ('exec', PROXY, 'caddy', 'reload', '--config', MOUNTED_CONFIG, '--adapter', 'caddyfile')
        try:
            config.write_bytes(candidate)
            docker(*reload_command)
        except (OSError, subprocess.SubprocessError, KeyboardInterrupt):
            config.write_bytes(original)
            docker(*reload_command)
            return 6
        return 0


def publish(name, upstream_port, digest, *, rebind=False):
    config = Path(CONFIG)
    with open('/run/dev-check-project-publication.lock', 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 7
        original = config.read_bytes()
        *_, projects = publication_section(original.decode())
        if rebind and name not in projects:
            return 10
        attempts = 3 if rebind else 1
        for attempt in range(attempts):
            try:
                page = docker('exec', PROXY, 'wget', '-qO-', '-T', '8',
                              f'http://{UPSTREAM}:{upstream_port}/', capture=True)
                break
            except subprocess.SubprocessError:
                if attempt + 1 == attempts:
                    return 4
                time.sleep(0.5)
        if hashlib.sha256(page).hexdigest() != digest:
            return 4

        if docker('exec', PROXY, 'cat', MOUNTED_CONFIG, capture=True) != original:
            return 5
        try:
            updated, port = build_candidate(original.decode(), name, upstream_port)
            candidate = updated.encode()
        except ValueError:
            return 5
        ca = docker('exec', PROXY, 'cat', '/data/caddy/pki/authorities/local/root.crt', capture=True)
        if candidate == original:
            try:
                verify_route(port, page, ca)
            except (ValueError, subprocess.SubprocessError):
                # The file can already contain the route while Caddy is still serving an older configuration.
                pass
            else:
                print(port, flush=True)
                return verify_public_port(port, page, ca)

        try:
            docker('exec', '-i', PROXY, 'caddy', 'validate', '--config', '-',
                   '--adapter', 'caddyfile', data=candidate)
        except subprocess.CalledProcessError:
            return 5
        if config.read_bytes() != original:
            return 5
        backup = run('mktemp', f'{CONFIG}.before-dev-check-{name}.XXXXXXXX', capture=True).decode().strip()
        run('cp', '-p', CONFIG, backup)

        reload_command = ('exec', PROXY, 'caddy', 'reload', '--config', MOUNTED_CONFIG, '--adapter', 'caddyfile')
        try:
            # Keep the inode because the running container bind-mounts this file.
            config.write_bytes(candidate)
            docker(*reload_command)
            verify_route(port, page, ca)
        except (OSError, ValueError, subprocess.SubprocessError, KeyboardInterrupt):
            try:
                config.write_bytes(original)
                docker(*reload_command)
            except (OSError, subprocess.SubprocessError):
                return 8
            return 6
        print(port, flush=True)
        return verify_public_port(port, page, ca)


def main():
    args = sys.argv[1:]
    try:
        if args in (['routes'], ['published']):
            *_, projects = publication_section(Path(CONFIG).read_text())
            ports = {name: public for name, (public, _) in projects.items()}
            print(json.dumps(published_ports(ports) if args == ['published'] else ports))
            return 0
        if args[:1] == ['release'] and len(args) >= 2:
            requested = {}
            for entry in args[1:]:
                match = re.fullmatch(rf'({PROJECT}):([0-9]{{1,5}})', entry)
                if not match or match[1] in requested:
                    return 2
                requested[match[1]] = int(match[2])
            return release_ports(requested)
    except (OSError, ValueError, subprocess.SubprocessError):
        return 1
    rebind = args[:1] == ['rebind']
    if rebind:
        args = args[1:]
    if len(args) != 3:
        return 2
    name, port, digest = args
    if (not 2 <= len(name) <= 48 or not re.fullmatch(PROJECT, name)
            or not re.fullmatch(r'[0-9]{1,5}', port) or not 1024 <= int(port) <= 65535 or (not rebind and port == '8443')
            or not re.fullmatch(r'[a-f0-9]{64}', digest)):
        return 2
    try:
        return publish(name, int(port), digest, rebind=rebind)
    except (OSError, ValueError, subprocess.SubprocessError):
        return 1


if __name__ == '__main__':
    sys.exit(main())
