import concurrent.futures
import json
import os
import re
import socket
import subprocess
import sys
import time
from pathlib import Path


GROUP = sys.argv[1]
PASSWORD = sys.stdin.readline()
HOME = Path.home()
MANIFESTS = {'package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'go.mod', 'composer.json',
             'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'tauri.conf.json', 'Dockerfile',
             'compose.yaml', 'docker-compose.yml'}
EXCLUDED = {'.git', 'node_modules', '.output', 'vendor', 'dist', 'build', 'volumes', 'data', 'target', 'supabase'}
JS_STACK = {'@tanstack/react-start': 'TanStack Start', '@tanstack/react-router': 'TanStack Router',
            '@tanstack/react-query': 'TanStack Query', '@tanstack/vue-query': 'TanStack Query',
            'next': 'Next.js', 'nuxt': 'Nuxt', 'nitro': 'Nitro', 'nitropack': 'Nitro', 'react': 'React',
            'vue': 'Vue', 'typescript': 'TypeScript', 'vite': 'Vite', 'tailwindcss': 'Tailwind CSS',
            '@supabase/supabase-js': 'Supabase', 'express': 'Express', '@nestjs/core': 'NestJS'}
IMAGE_STACK = {'postgres': 'PostgreSQL', 'supabase': 'Supabase', 'nginx': 'Nginx', 'rabbitmq': 'RabbitMQ',
               'caddy': 'Caddy', 'ollama': 'Ollama', 'redis': 'Redis', 'minio': 'MinIO', 'rustfs': 'RustFS'}


def run(args, elevated=False, timeout=7):
    command = ['sudo', '-S', '-p', '', '--', *args] if elevated else args
    try:
        return subprocess.run(command, input=PASSWORD if elevated else '', capture_output=True,
                              text=True, errors='replace', timeout=timeout, env={**os.environ, 'LC_ALL': 'C'})
    except (OSError, subprocess.TimeoutExpired):
        return subprocess.CompletedProcess(args, 1, '')


def runtime():
    containers = run(['docker', 'ps', '--format', '{{json .}}'])
    elevated = containers.returncode != 0
    if elevated:
        containers = run(['docker', 'ps', '--format', '{{json .}}'], True)
    if containers.returncode:
        return None, False
    rows = [json.loads(line) for line in containers.stdout.splitlines()]
    names = [row['Names'] for row in rows]
    if not names:
        return rows, True
    inspected = run(['docker', 'inspect', '--format', CONTAINER_METADATA_FORMAT, *names], elevated)
    metadata = parse_container_metadata(inspected.stdout)
    args = ['docker', 'stats', '--no-stream', '--format', '{{json .}}', *names]
    stats = run(args, elevated, 12)
    usage = {}
    for line in stats.stdout.splitlines():
        row = json.loads(line)
        match = re.match(r'^([0-9.]+)\s*([KMGTPE]?i?B)', row.get('MemUsage', ''))
        if match:
            number, unit = match.groups()
            power = 'KMGTPE'.find(unit[0]) + 1 if unit != 'B' else 0
            usage[row['Name']] = round(float(number) * (1024 if 'i' in unit else 1000) ** power)
    for row in rows:
        row['memory'] = usage.get(row['Names'])
        row['metadata'] = metadata.get(row['Names'])
    return rows, inspected.returncode == 0


def manifests(path, elevated):
    match_names = []
    for name in sorted(MANIFESTS):
        if match_names:
            match_names.append('-o')
        match_names.extend(['-name', name])
    skip_dirs = []
    for name in sorted(EXCLUDED):
        if skip_dirs:
            skip_dirs.append('-o')
        skip_dirs.extend(['-name', name])
    result = run(['find', str(path), '-maxdepth', '2', '(', *skip_dirs, ')', '-prune', '-o',
                  '-type', 'f', '(', *match_names, ')', '-print0'], elevated)
    return [Path(name) for name in result.stdout.split('\0') if name]


MANIFEST_STACK = {'pom.xml': ('Maven',), 'build.gradle': ('JVM', 'Gradle'),
                  'build.gradle.kts': ('JVM', 'Gradle'), 'go.mod': ('Go',), 'Cargo.toml': ('Rust',),
                  'composer.json': ('PHP', 'Composer'), 'requirements.txt': ('Python',),
                  'pyproject.toml': ('Python',), 'tauri.conf.json': ('Tauri',), 'Dockerfile': ('Docker',),
                  'compose.yaml': ('Docker',), 'docker-compose.yml': ('Docker',)}


def manifest_stack(file, elevated):
    result = set(MANIFEST_STACK.get(file.name, ()))
    if file.name not in {'package.json', 'pom.xml'}:
        return result
    content = run(['head', '-c', '262144', '--', str(file)], elevated).stdout
    if file.name == 'pom.xml':
        if 'spring-boot' in content:
            result.update(('Java', 'Spring Boot'))
        elif file.parent.joinpath('src/main/java').is_dir() or '<maven.compiler.' in content:
            result.add('Java')
        return result

    result.add('Node.js')
    try:
        package = json.loads(content)
        if isinstance(package, dict):
            deps = set(package.get('dependencies') or {}) | set(package.get('devDependencies') or {})
            result.update(tag for name, tag in JS_STACK.items() if name in deps)
    except (TypeError, ValueError):
        pass
    return result


def project(path, container_rows):
    elevated = not os.access(path, os.R_OK | os.X_OK)
    files = {file: manifest_stack(file, elevated) for file in manifests(path, elevated)}
    evidence = {}
    for file, tags in files.items():
        for tag in tags:
            evidence.setdefault(tag, {'manifests': [], 'containers': []})['manifests'].append(str(file.relative_to(path)))
    sizes = run(['nice', '-n', '15', 'du', '-x', '-B1', '--max-depth=1', '-0', '--', str(path)], elevated, 18)
    disk = {}
    for line in sizes.stdout.split('\0'):
        size, sep, name = line.partition('\t')
        if sep and size.isdecimal():
            disk[name] = int(size)
    components = []
    for child in sorted({file.parent for file in files if file.parent.parent == path}):
        child_files = [file for file in files if file.parent == child]
        if {file.name for file in child_files} <= {'Dockerfile', 'compose.yaml', 'docker-compose.yml'}:
            continue
        components.append({'name': child.name, 'path': str(child), 'diskBytes': disk.get(str(child)),
                           'stack': sorted({tag for file in child_files for tag in files[file]})})

    roots = project_roots(path)
    services = []
    for row in container_rows or []:
        metadata = row['metadata']
        if metadata is None:
            labels = dict(label.split('=', 1) for label in row['Labels'].split(',') if '=' in label)
            if not container_belongs_to_project({'labels': labels, 'mounts': []}, roots):
                continue
        elif not container_belongs_to_project(metadata, roots):
            continue
        name, image = row['Names'], row['Image']
        ports = metadata['ports'] if metadata else {}
        services.append({'name': name, 'image': image, 'memoryBytes': row.get('memory'), 'ports': ports})
        parts = re.split(r'[/:-]', image.lower())
        tags = {tag for token, tag in IMAGE_STACK.items() if token in parts}
        for tag in tags:
            evidence.setdefault(tag, {'manifests': [], 'containers': []})['containers'].append(name)

    if services and 'Docker' not in evidence:
        evidence['Docker'] = {'manifests': [], 'containers': sorted(service['name'] for service in services)}

    available = [service['memoryBytes'] for service in services if service['memoryBytes'] is not None]
    memory = None if container_rows is None or (services and not available) else sum(available)
    preview = path / 'index.html'
    return {'name': path.name, 'path': str(path), 'diskBytes': disk.get(str(path)),
            'hasPreview': GROUP == 'dev' and not preview.is_symlink() and preview.is_file(),
            'diskPartial': sizes.returncode != 0 and str(path) in disk,
            'memoryBytes': memory, 'memoryPartial': memory is not None and len(available) != len(services),
            'stack': sorted(evidence),
            'technologySources': {tag: {'manifests': sorted(sources['manifests']), 'containers': sorted(sources['containers'])}
                                  for tag, sources in evidence.items()},
            'components': components, 'services': sorted(services, key=lambda row: row['name'])}


def volumes():
    result = run(['df', '-l', '-B1', '--output=source,size,used,avail,target'])
    disks = []
    for line in result.stdout.splitlines()[1:]:
        source, total, used, free, path = line.split(maxsplit=4)
        if source.startswith('/dev/') and not source.startswith('/dev/loop'):
            disks.append({'path': path, 'totalBytes': int(total), 'usedBytes': int(used), 'freeBytes': int(free)})
    return sorted(disks, key=lambda row: row['path'])


def server_memory():
    text = Path('/proc/meminfo').read_text()
    memory = {key: int(value) * 1024 for key, value in re.findall(r'^(MemTotal|MemAvailable):\s+(\d+)', text, re.M)}
    return {'totalBytes': memory['MemTotal'], 'usedBytes': memory['MemTotal'] - memory['MemAvailable']}


def cpu_times():
    with open('/proc/stat') as stat:
        fields = stat.readline().split()
    if fields[0] != 'cpu' or len(fields) < 9:
        raise ValueError('CPU counters are unavailable')
    counters = [int(value) for value in fields[1:9]]
    return sum(counters), counters[3] + counters[4]


def cpu_percent():
    try:
        total, idle = cpu_times()
        time.sleep(0.6)
        next_total, next_idle = cpu_times()
        elapsed = next_total - total
        if elapsed <= 0:
            return None
        busy = 1 - (next_idle - idle) / elapsed
        return round(max(0, min(1, busy)) * 100, 1)
    except (OSError, ValueError, IndexError):
        return None


def collect():
    root = HOME / ('dev-projects' if GROUP == 'dev' else 'magnat')
    paths = sorted(path for path in root.iterdir() if path.is_dir() and not path.is_symlink()
                   and not path.name.startswith('.')) if GROUP == 'dev' else [root]
    disks = volumes()
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        storage = pool.submit(storage_inventory, disks, paths, root, PASSWORD)
        rows, docker_ports_available = runtime()
        projects = list(pool.map(lambda path: project(path, rows), paths))
    return {'hostname': socket.gethostname(), 'available': True, 'disks': disks, 'storage': storage.result(),
            'memory': server_memory(), 'cpuPercent': cpu_percent(),
            'dockerPortsAvailable': docker_ports_available, 'projects': projects}


print(json.dumps(collect(), ensure_ascii=True))
