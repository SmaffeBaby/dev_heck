import concurrent.futures
import fcntl
import json
import os
import re
import socket
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from xml.etree import ElementTree

try:
    import tomllib
except ImportError:
    tomllib = None


GROUP = sys.argv[1]
PASSWORD = sys.stdin.readline()
HOME = Path.home()
MANIFESTS = {'package.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'go.mod', 'composer.json',
             'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'tauri.conf.json', 'Dockerfile',
             'compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'}
EXCLUDED = {'.git', 'node_modules', '.output', 'vendor', 'dist', 'build', 'volumes', 'data', 'target',
            'supabase', '.nuxt', '.next', '.venv', 'venv', '.gradle', '.cache', '.turbo',
            '.deploy-backup', 'backups', '__pycache__'}
JS_STACK = {'@tanstack/react-start': 'TanStack Start', '@tanstack/react-router': 'TanStack Router',
            '@tanstack/react-query': 'TanStack Query', '@tanstack/vue-query': 'TanStack Query',
            'next': 'Next.js', 'nuxt': 'Nuxt', 'nitro': 'Nitro', 'nitropack': 'Nitro', 'react': 'React',
            'vue': 'Vue', 'typescript': 'TypeScript', 'vite': 'Vite', 'tailwindcss': 'Tailwind CSS',
            '@supabase/supabase-js': 'Supabase', 'express': 'Express', '@nestjs/core': 'NestJS',
            '@nuxtjs/i18n': 'Nuxt I18n', '@nuxtjs/i18n-edge': 'Nuxt I18n', 'vue-i18n': 'Vue I18n',
            'i18next': 'i18next', 'react-i18next': 'react-i18next', 'pinia': 'Pinia',
            'vue-router': 'Vue Router', 'lucide-react': 'Lucide React', 'lucide-vue-next': 'Lucide Vue',
            'monaco-editor': 'Monaco Editor', '@tanstack/charts': 'TanStack Charts', 'flowbite': 'Flowbite',
            '@number-flow/vue': 'Number Flow (Vue)', 'autoprefixer': 'Autoprefixer', 'postcss': 'PostCSS'}

JS_FRONTEND = {'react', 'react-dom', 'vue', 'svelte', 'nuxt', 'next', '@angular/core', '@tanstack/react-start'}
JS_BACKEND = {'express', '@nestjs/core', 'fastify', 'koa', 'nitro', 'nitropack'}
JS_SECTIONS = ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies')
COMPOSE_FILES = {'compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'}
IMAGE_STACK = {'postgres': 'PostgreSQL', 'supabase': 'Supabase', 'nginx': 'Nginx', 'rabbitmq': 'RabbitMQ',
               'caddy': 'Caddy', 'ollama': 'Ollama', 'redis': 'Redis', 'minio': 'MinIO', 'rustfs': 'RustFS',
               'haproxy': 'HAProxy'}


def run(args, elevated=False, timeout=7):
    command = ['sudo', '-S', '-p', '', '--', *args] if elevated else args
    try:
        return subprocess.run(command, input=PASSWORD if elevated else '', capture_output=True,
                              text=True, errors='replace', timeout=timeout, env={**os.environ, 'LC_ALL': 'C'})
    except (OSError, subprocess.TimeoutExpired):
        return subprocess.CompletedProcess(args, 1, '')


def container_cgroup(container):
    pid = container.get('pid')
    if not isinstance(pid, int) or pid <= 0:
        return None
    try:
        for line in Path(f'/proc/{pid}/cgroup').read_text().splitlines():
            if line.startswith('0::/'):
                path = Path('/sys/fs/cgroup') / line[4:]
                container_id = container['id']
                if container_id in path.parts or f'docker-{container_id}.scope' in path.parts:
                    return path
    except OSError:
        pass
    return None


def cgroup_counter(path, field):
    for line in path.read_text().splitlines():
        key, value = line.split(maxsplit=1)
        if key == field:
            return int(value)
    raise ValueError(f'Missing cgroup counter: {field}')


def cgroup_cpu_sample(path):
    usage = cgroup_counter(path / 'cpu.stat', 'usage_usec')
    return usage, time.monotonic_ns()


def cgroup_stats(metadata):
    samples = {}
    for name, container in metadata.items():
        path = container_cgroup(container)
        if path is not None:
            try:
                samples[name] = (path, *cgroup_cpu_sample(path))
            except (OSError, ValueError):
                pass
    if samples:
        time.sleep(0.6)
    usage = {}
    cpu = {}
    for name, (path, previous, started) in samples.items():
        try:
            current, finished = cgroup_cpu_sample(path)
            if finished <= started or current < previous:
                continue
            memory = int((path / 'memory.current').read_text())
            inactive_file = cgroup_counter(path / 'memory.stat', 'inactive_file')
            # Match Docker's Linux memory usage, excluding inactive file cache.
            usage[name] = memory - inactive_file if 0 <= inactive_file < memory else memory
            elapsed_usec = (finished - started) / 1000
            cpu[name] = round((current - previous) / elapsed_usec * 100, 2)
        except (OSError, ValueError):
            pass
    return usage, cpu


def docker_stats(names, elevated):
    args = ['docker', 'stats', '--no-stream', '--format', '{{json .}}', *names]
    stats = run(args, elevated, 12)
    usage = {}
    cpu = {}
    for line in stats.stdout.splitlines():
        row = json.loads(line)
        percent = row.get('CPUPerc', '')
        if re.fullmatch(r'[0-9]+(?:\.[0-9]+)?%', percent):
            cpu[row['Name']] = float(percent[:-1])
        match = re.match(r'^([0-9.]+)\s*([KMGTPE]?i?B)', row.get('MemUsage', ''))
        if match:
            number, unit = match.groups()
            power = 'KMGTPE'.find(unit[0]) + 1 if unit != 'B' else 0
            usage[row['Name']] = round(float(number) * (1024 if 'i' in unit else 1000) ** power)
    return usage, cpu


def runtime(collect_metrics=True):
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
    inspected = run(['docker', 'inspect', '--format',
                     CONTAINER_METADATA_FORMAT + '\t{{json .State.StartedAt}}\t{{json .State.Pid}}', *names], elevated)
    metadata = parse_container_metadata(inspected.stdout)
    usage, cpu = {}, {}
    if collect_metrics:
        usage, cpu = cgroup_stats(metadata)
        missing = [name for name in names if name not in usage or name not in cpu]
        if missing:
            fallback_usage, fallback_cpu = docker_stats(missing, elevated)
            usage.update(fallback_usage)
            cpu.update(fallback_cpu)
    for row in rows:
        row['memory'] = usage.get(row['Names'])
        row['cpu'] = cpu.get(row['Names'])
        row['metadata'] = metadata.get(row['Names'])
    return rows, inspected.returncode == 0


def manifests(path, elevated):
    match_names = []
    for name in sorted(MANIFESTS):
        if match_names:
            match_names.append('-o')
        match_names.extend(['-name', name])
    match_names.extend(['-o', '-name', 'requirements*.txt'])
    skip_dirs = []
    for name in sorted(EXCLUDED):
        if skip_dirs:
            skip_dirs.append('-o')
        skip_dirs.extend(['-name', name])
    result = run(['find', str(path), '(', *skip_dirs, ')', '-prune', '-o',
                  '-type', 'f', '(', *match_names, ')', '-print0'], elevated)
    return [Path(name) for name in result.stdout.split('\0') if name]


MANIFEST_STACK = {'pom.xml': ('Maven',), 'build.gradle': ('JVM', 'Gradle'),
                  'build.gradle.kts': ('JVM', 'Gradle'), 'go.mod': ('Go',), 'Cargo.toml': ('Rust',),
                  'composer.json': ('PHP', 'Composer'), 'requirements.txt': ('Python',),
                  'pyproject.toml': ('Python',), 'tauri.conf.json': ('Tauri',), 'Dockerfile': ('Docker',),
                  **dict.fromkeys(COMPOSE_FILES, ('Docker',))}


def js_dependencies(package, directory):
    dependencies = {section: package[section] for section in JS_SECTIONS
                    if isinstance(package.get(section), dict)}
    runtime_names = set().union(*(group.keys() for section, group in dependencies.items()
                                  if section != 'devDependencies'))
    declared_names = runtime_names | dependencies.get('devDependencies', {}).keys()
    if directory.lower() in {'api', 'backend', 'server'} or (declared_names & JS_BACKEND and not declared_names & JS_FRONTEND):
        runtime = 'backend'
    else:
        runtime = 'frontend'
    for section, group in dependencies.items():
        for name, spec in group.items():
            alias = re.match(r'^npm:((?:@[^/@]+/)?[^/@]+)(?:@|$)', spec) if isinstance(spec, str) else None
            package_name = alias[1] if alias else name
            category = 'tooling' if section == 'devDependencies' and name not in runtime_names else runtime
            yield JS_STACK.get(package_name, package_name), category, name


def python_names(requirements):
    for requirement in requirements:
        match = re.match(r'^\s*([a-zA-Z0-9][a-zA-Z0-9._-]*)(?=\s*(?:$|[#\[<>=!~;@]))', requirement)
        if match:
            yield re.sub(r'[-_.]+', '-', match[1]).lower()


def declared_dependencies(file, content):
    name = file.name
    if name == 'package.json':
        package = json.loads(content)
        if isinstance(package, dict):
            yield from js_dependencies(package, file.parent.name)
    elif name == 'composer.json':
        package = json.loads(content)
        if isinstance(package, dict):
            for section, category in [('require', 'backend'), ('require-dev', 'tooling')]:
                group = package.get(section)
                if isinstance(group, dict):
                    for dependency in group:
                        if '/' in dependency:
                            yield dependency, category, dependency
    elif name == 'pom.xml':
        root = ElementTree.fromstring(content)
        for parent in [root, *root.findall('./{*}profiles/{*}profile')]:
            for dependency in parent.findall('./{*}dependencies/{*}dependency'):
                group = dependency.findtext('{*}groupId')
                artifact = dependency.findtext('{*}artifactId')
                if group and artifact:
                    coordinate = f'{group.strip()}:{artifact.strip()}'
                    category = 'tooling' if dependency.findtext('{*}scope', '').strip() == 'test' else 'backend'
                    yield coordinate, category, coordinate
    elif name in {'build.gradle', 'build.gradle.kts'}:
        for scope, coordinate in re.findall(
            r'''(?m)^\s*(\w+)\s*\(?\s*["']([\w.\-]+:[\w.\-]+)(?=[:"'])''', content,
        ):
            if scope == 'classpath' or 'test' in scope.lower():
                category = 'tooling'
            elif coordinate.startswith(('androidx.', 'com.android.', 'com.google.android.')):
                category = 'native'
            else:
                category = 'backend'
            yield coordinate, category, coordinate
    elif name == 'go.mod':
        in_require = False
        for line in content.splitlines():
            spec, _, comment = line.partition('//')
            spec = spec.strip()
            if re.fullmatch(r'require\s*\(', spec):
                in_require = True
            elif spec == ')':
                in_require = False
            elif not comment.strip().startswith('indirect'):
                match = re.fullmatch(r'(?:require\s+)?(\S+)\s+v\d\S*', spec)
                if match and (in_require or spec.startswith('require ')):
                    yield match[1], 'backend', match[1]
    elif name.startswith('requirements') and name.endswith('.txt'):
        for dependency in python_names(content.splitlines()):
            yield dependency, 'backend' if name == 'requirements.txt' else 'tooling', dependency
    elif name in {'pyproject.toml', 'Cargo.toml'} and tomllib:
        config = tomllib.loads(content)
        if name == 'pyproject.toml':
            project = config.get('project', {})
            poetry = config.get('tool', {}).get('poetry', {})
            requirements = [*project.get('dependencies', []), *poetry.get('dependencies', {})]
            for optional in project.get('optional-dependencies', {}).values():
                requirements.extend(optional)
            for dependency in python_names(requirements):
                if dependency != 'python':
                    yield dependency, 'backend', dependency
            for dependency in python_names(config.get('build-system', {}).get('requires', [])):
                yield dependency, 'tooling', dependency
            for group in config.get('dependency-groups', {}).values():
                for dependency in python_names(item for item in group if isinstance(item, str)):
                    yield dependency, 'tooling', dependency
            for group in poetry.get('group', {}).values():
                for dependency in python_names(group.get('dependencies', {})):
                    yield dependency, 'tooling', dependency
            for dependency in python_names(poetry.get('dev-dependencies', {})):
                yield dependency, 'tooling', dependency
        else:
            tables = [config, config.get('workspace', {}), *config.get('target', {}).values()]
            for table in tables:
                for section in ('dependencies', 'dev-dependencies', 'build-dependencies'):
                    for alias, spec in table.get(section, {}).items():
                        dependency = spec.get('package', alias) if isinstance(spec, dict) else alias
                        yield dependency, 'native' if section == 'dependencies' else 'tooling', dependency


def manifest_stack(file, elevated):
    result = {tag: set() for tag in MANIFEST_STACK.get(file.name, ())}
    if file.name in COMPOSE_FILES | {'tauri.conf.json'}:
        return result
    content = run(['head', '-c', '262144', '--', str(file)], elevated).stdout
    if file.name == 'Dockerfile':
        for image in re.findall(r'(?im)^\s*FROM\s+(?:--platform=\S+\s+)?([^\s]+)', content):
            result.update({tag: set() for tag in image_stack(image)})
        return result
    if file.name == 'package.json':
        result['Node.js'] = set()
    if file.name.startswith('requirements'):
        result['Python'] = set()
    if file.name == 'pom.xml':
        if 'spring-boot' in content:
            result.update({'Java': set(), 'Spring Boot': set()})
        elif ('<maven.compiler.' in content
              or run(['test', '-d', str(file.parent / 'src/main/java')], elevated).returncode == 0):
            result['Java'] = set()
    try:
        for tag, section, dependency in declared_dependencies(file, content):
            result.setdefault(tag, set()).add((section, dependency))
    except (ValueError, ElementTree.ParseError, AttributeError, TypeError):
        pass
    return result


def technology_evidence():
    return {'manifests': [], 'containers': [], 'packages': set(), 'sections': set()}


def image_stack(image):
    parts = re.split(r'[/:-]', image.lower())
    return {tag for token, tag in IMAGE_STACK.items() if token in parts}


def stack_source(path, container_rows):
    if GROUP != 'dev' or path.name != 'photobank':
        return path, None

    # Both backends ship in the same archive. The running image selects the module.
    releases = Path(PROJECT_DEPLOYMENT_ROOTS[path.name][0])
    for row in container_rows or []:
        labels = (row['metadata'] or {}).get('labels', {})
        if labels.get('com.docker.compose.service') != 'backend':
            continue
        image = re.fullmatch(r'photobank-dev-backend(-rust)?:([0-9a-f]{40})', row['Image'])
        if image and labels.get('com.docker.compose.project.working_dir') == str(releases / image[2]):
            inactive = 'photobank-backend-dev' if image[1] else 'photobank-backend-rust'
            return releases / image[2], inactive
    return path, None


def project(path, container_rows, releases):
    project_name = path.name
    release = releases.get(project_name)
    if release is not None:
        path = release
    stack_root, inactive = stack_source(path, container_rows)
    elevated = not os.access(stack_root, os.R_OK | os.X_OK)
    candidates = manifests(stack_root, elevated)
    if stack_root != path and not candidates:
        stack_root = path
        elevated = not os.access(path, os.R_OK | os.X_OK)
        candidates = manifests(path, elevated)
    files = {file: manifest_stack(file, elevated) for file in candidates
             if file.relative_to(stack_root).parts[0] != inactive}
    evidence = {}
    for file, tags in files.items():
        for tag, dependencies in tags.items():
            source = evidence.setdefault(tag, technology_evidence())
            source['manifests'].append(str(file.relative_to(stack_root)))
            for section, dependency in dependencies:
                source['sections'].add(section)
                source['packages'].add(dependency)
    components = []
    for child in sorted({file.parent for file in files if file.parent.parent == stack_root}):
        child_files = [file for file in files if file.parent == child]
        if {file.name for file in child_files} <= COMPOSE_FILES | {'Dockerfile'}:
            continue
        components.append({'name': child.name, 'path': str(child), 'diskBytes': None,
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
        services.append({'name': name, 'image': image, 'state': row.get('State'), 'memoryBytes': row.get('memory'), 'ports': ports})
        for tag in image_stack(image):
            evidence.setdefault(tag, technology_evidence())['containers'].append(name)

    if services and 'Docker' not in evidence:
        evidence['Docker'] = {**technology_evidence(), 'containers': [service['name'] for service in services]}

    available = [service['memoryBytes'] for service in services if service['memoryBytes'] is not None]
    memory = None if container_rows is None or (services and not available) else sum(available)
    preview = path / 'index.html'
    return {'name': project_name, 'path': str(path),
            'managedDeployment': release is not None, 'diskBytes': None,
            'hasPreview': GROUP == 'dev' and not preview.is_symlink() and preview.is_file(),
            'diskPartial': False,
            'memoryBytes': memory, 'memoryPartial': memory is not None and len(available) != len(services),
            'stack': sorted(evidence),
            'technologySources': {tag: {kind: sorted(values) for kind, values in sources.items() if values or kind in {'manifests', 'containers'}}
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


def directory_disk(path, timeout=18):
    elevated = not os.access(path, os.R_OK | os.X_OK)
    args = ['nice', '-n', '15', 'du', '-x', '-B1', '--max-depth=1', '-0', '--', str(path)]
    sizes = run(args, elevated, timeout)
    # A readable project can still contain directories owned by containers.
    if sizes.returncode and not elevated and 'Permission denied' in (sizes.stderr or ''):
        complete = run(args, True, timeout)
        if complete.returncode == 0:
            sizes = complete
    disk = {}
    for line in sizes.stdout.split('\0'):
        size, sep, name = line.partition('\t')
        if sep and size.isdecimal():
            disk[name] = int(size)
    root_size = disk.pop(str(path), None)
    if root_size is None:
        return None
    return {'bytes': root_size, 'partial': sizes.returncode != 0, 'components': disk}


def project_container_disks(paths):
    args = ['docker', 'ps', '-a', '--quiet', '--no-trunc']
    listing = run(args)
    elevated = listing.returncode != 0
    if elevated:
        listing = run(args, True)
    if listing.returncode:
        return {}
    ids = listing.stdout.split()
    if not ids:
        return {path: {'containerBytes': 0} for path in paths}
    inspected = run(['docker', 'inspect', '--type', 'container', '--format', CONTAINER_METADATA_FORMAT, *ids], elevated)
    if inspected.returncode:
        return {}
    metadata = parse_container_metadata(inspected.stdout)
    if {container['id'] for container in metadata.values()} != set(ids):
        return {}
    roots = {path: project_roots(path) for path in paths}
    selected = {path: {container['id'] for container in metadata.values()
                      if container_belongs_to_project(container, project_roots_for_path)}
                for path, project_roots_for_path in roots.items()}
    try:
        sizes, images = measure_container_disks(set().union(*selected.values()),
                                                lambda args, timeout: run(['docker', *args], elevated, timeout))
    except (RuntimeError, ValueError):
        return {path: {'containerBytes': 0} for path, ids in selected.items() if not ids}
    names = {container['id']: name for name, container in metadata.items()}
    result = {}
    for path, ids in selected.items():
        # A shared image contributes only once, even when it has multiple replicas.
        consumers = {}
        for container_id in sorted(ids):
            image = sizes[container_id][0]
            consumers.setdefault(image, []).append(names[container_id])
        parts = [{'name': ', '.join(sorted(users)), 'bytes': images[image]} for image, users in consumers.items()]
        result[path] = {
            'containerBytes': total_container_disk(ids, sizes, images),
            'containerImages': parts,
        }
    return result


def project_disks(paths, releases):
    actual_paths = [releases.get(path.name, path) for path in paths]
    container_sizes = project_container_disks(actual_paths)
    constrained = os.geteuid() == 0
    timeout = 60 if constrained else 18
    with concurrent.futures.ThreadPoolExecutor(max_workers=1 if constrained else 3) as pool:
        directories = list(pool.map(lambda path: directory_disk(path, timeout), actual_paths))
    return {str(path): {'directory': directory, **container_sizes.get(path, {'containerBytes': None})}
            for path, directory in zip(actual_paths, directories)}


SUPABASE_SERVICES = {'auth', 'db', 'rest', 'realtime', 'storage', 'studio', 'meta',
                     'imgproxy', 'api-gw', 'kong', 'gateway', 'functions', 'edge-functions',
                     'analytics', 'vector', 'pooler', 'supavisor', 'inbucket'}


def supabase_containers(rows):
    def official(row):
        image = row['Image'].lower()
        return image.startswith('supabase/') or '/supabase/' in image

    groups = {row['metadata']['labels'].get('com.docker.compose.project') for row in rows if official(row)}
    groups.discard(None)
    groups.discard('')
    names = set()
    for row in rows:
        labels = row['metadata']['labels']
        group = labels.get('com.docker.compose.project', '')
        service = labels.get('com.docker.compose.service', '')
        if (official(row) or re.search(r'(?:^|[-_.])supabase(?:[-_.]|$)', row['Names'], re.I)
                or re.search(r'(?:^|[-_.])supabase(?:[-_.]|$)', group, re.I)
                or (group in groups and service in SUPABASE_SERVICES)):
            names.add(row['Names'])
    return names


def load_summary(rows, cores):
    ram = [row['memory'] for row in rows]
    cpu = [row['cpu'] for row in rows]
    return {
        'ramBytes': sum(ram) if None not in ram else None,
        'cpuPercent': round(min(100, sum(cpu) / cores), 2) if cores and None not in cpu else None,
    }


def project_load(paths, releases, rows, complete):
    if rows is None or not complete or any(row['metadata'] is None for row in rows):
        return None, None
    cores = os.cpu_count()
    supabase = supabase_containers(rows)
    samples = {}
    matched = {}
    for path in paths:
        roots = project_roots(releases.get(path.name, path))
        containers = [row for row in rows if container_belongs_to_project(row['metadata'], roots)]
        matched.update((row['Names'], row) for row in containers)
        samples[path.name] = {
            **load_summary(containers, cores),
            'containers': {
                row['Names']: {**load_summary([row], cores), 'supabase': row['Names'] in supabase}
                for row in containers
            },
        }
    groups = {
        'all': list(matched.values()),
        'supabase': [row for name, row in matched.items() if name in supabase],
        'other': [row for name, row in matched.items() if name not in supabase],
    }
    return samples, {name: load_summary(containers, cores) for name, containers in groups.items()}


def project_paths(root):
    return sorted(path for path in root.iterdir() if path.is_dir() and not path.is_symlink()
                  and not path.name.startswith('.')) if GROUP == 'dev' else [root]


def cached_disk_measurement(cache_dir, mode, refresh, measure):
    cache_dir.mkdir(mode=0o700, exist_ok=True)
    metadata = cache_dir.lstat()
    if not stat.S_ISDIR(metadata.st_mode) or metadata.st_uid != os.geteuid() or metadata.st_mode & 0o077:
        raise PermissionError('Disk measurements require a private cache directory')
    max_age = 900 if mode == 'storage' else (60 if refresh else 300)
    cache_file = cache_dir / f'{mode}.json'
    # All clients and both disk measurement modes share the same host lock.
    with (cache_dir / 'scan.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            cached = json.loads(cache_file.read_text())
            age = time.monotonic() - cached['collectedAt']
            if 0 <= age < max_age and (mode != 'storage' or cached.get('backupVersion') == BACKUP_VERSION):
                return cached['value']
        except (OSError, ValueError, KeyError, TypeError):
            pass
        value = measure()
        if mode == 'storage':
            mark_backups(GROUP, value)
        with tempfile.NamedTemporaryFile(mode='w', dir=cache_dir, delete=False) as temporary:
            path = Path(temporary.name)
            try:
                json.dump({'collectedAt': time.monotonic(), 'value': value, 'backupVersion': BACKUP_VERSION}, temporary)
                temporary.close()
                path.replace(cache_file)
            finally:
                path.unlink(missing_ok=True)
        return value


def collect(mode):
    root = HOME / ('dev-projects' if GROUP == 'dev' else 'magnat')
    paths = project_paths(root)
    if mode == 'storage':
        return storage_inventory(volumes(), paths, root, PASSWORD, constrained=os.geteuid() == 0)
    release = dev_check_release(GROUP, 'dev-check')
    releases = {'dev-check': release} if release else {}
    projects = sorted(set(paths) | {root / name for name in releases})
    if mode == 'project-disks':
        return project_disks(projects, releases)
    rows, docker_ports_available = runtime(mode != 'metadata')
    if mode == 'history':
        metrics = history_metrics()
        project_samples, container_load = project_load(projects, releases, rows, docker_ports_available)
        if container_load is not None:
            total = metrics['memory']['totalBytes']
            for sample in container_load.values():
                ram = sample.pop('ramBytes')
                sample['ramPercent'] = round(min(100, ram / total * 100), 2) if ram is not None and total else None
        return {**metrics, 'projectLoad': project_samples, 'containerLoad': container_load}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        inventory = list(pool.map(lambda path: project(path, rows, releases), projects))
    metrics = {} if mode == 'metadata' else machine_metrics()
    return {'hostname': socket.gethostname(), 'cpuInfo': cpu_info(), 'available': True, 'disks': volumes(),
            **metrics,
            'dockerPortsAvailable': docker_ports_available, 'projects': inventory}


mode = sys.argv[2] if len(sys.argv) > 2 else None
if mode == 'delete-backups':
    if os.geteuid() != 0 or len(sys.argv) != 4:
        sys.exit(2)
    value = delete_backups(GROUP, sys.argv[3].split(','), BACKUP_CACHE)
elif os.geteuid() == 0 and mode in {'storage', 'project-disks'}:
    refresh = len(sys.argv) > 3 and sys.argv[3] == 'refresh'
    value = cached_disk_measurement(BACKUP_CACHE, mode, refresh, lambda: collect(mode))
else:
    value = collect(mode)
print(json.dumps(value, ensure_ascii=True))
