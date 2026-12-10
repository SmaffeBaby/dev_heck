import posixpath
import re


ARCHITECTURE_ROLES = {
    'src': 'Исходный код приложения',
    'app': 'Код приложения и его маршруты',
    'frontend': 'Код пользовательского интерфейса',
    'client': 'Клиентская часть приложения',
    'web': 'Веб-интерфейс',
    'components': 'Компоненты интерфейса',
    'pages': 'Страницы интерфейса',
    'views': 'Представления интерфейса',
    'layouts': 'Шаблоны страниц',
    'composables': 'Переиспользуемая логика интерфейса',
    'hooks': 'Переиспользуемая логика интерфейса',
    'queries': 'Запросы данных и управление их кешем',
    'routes': 'Маршруты приложения',
    'api': 'Код API',
    'backend': 'Серверная часть приложения',
    'server': 'Серверная часть приложения',
    'services': 'Логика приложения и интеграции',
    'controllers': 'Обработчики запросов',
    'models': 'Модели данных',
    'types': 'Типы данных',
    'utils': 'Вспомогательные функции',
    'public': 'Публичные статические файлы',
    'assets': 'Изображения, стили и другие ресурсы',
    'static': 'Статические файлы',
    'docker': 'Конфигурация контейнеров и прокси',
    'nginx': 'Конфигурация Nginx',
    'supabase': 'Конфигурация и миграции Supabase',
    'migrations': 'Миграции базы данных',
    'scripts': 'Скрипты автоматизации',
    'source': 'Исходный код проекта',
    'stack': 'Конфигурация развёртывания сервисов',
    'proxy': 'Конфигурация обратного прокси',
    'db': 'Подключение к базе данных и SQL-миграции',
    'tests': 'Автоматические тесты',
    'docs': 'Документация проекта',
    'config': 'Конфигурация приложения',
}
ARCHITECTURE_BRANCHES = {'src', 'app', 'apps', 'packages', 'frontend', 'client', 'web', 'backend', 'server',
                        'routes', 'services', 'queries', 'components', 'pages', 'source', 'stack', 'proxy', 'db'}
ARCHITECTURE_IGNORED = {'node_modules', 'vendor', 'dist', 'build', 'data', 'volumes', 'target', 'venv', 'backups', '__pycache__'}
COMPOSE_CONFIG = re.compile(r'(?:docker-)?compose(?:[.-][\w.-]+)?\.ya?ml', re.ASCII)
PROXY_CONFIG = re.compile(r'(?:[\w.-]*Caddyfile|[\w.-]+\.conf|[\w.-]+\.cfg)', re.ASCII | re.IGNORECASE)
SERVICE_KEY = r'[a-zA-Z0-9][a-zA-Z0-9_.-]*'
SOURCE_FILE = re.compile(r'[^.].*\.(?:[jt]sx?|vue|svelte)$')
API_REQUEST = re.compile(r'''\b(?:fetch|\$fetch|axios\.(?:get|post|put|patch|delete))\s*\(\s*['"`]/api(?:/|['"`])''')


def mapping_blocks(lines):
    """Read direct, plain-key mapping entries from a YAML block."""
    lines = [line for line in lines if line.strip() and not line.lstrip().startswith('#')]
    if not lines:
        return
    indent = min(len(line) - len(line.lstrip(' ')) for line in lines)
    entries = [(index, re.match(rf'^ {{{indent}}}({SERVICE_KEY}|<<):(?: +|$)(.*)', line))
               for index, line in enumerate(lines)
               if len(line) - len(line.lstrip(' ')) == indent and not line.lstrip().startswith('- ')]
    for entry, (index, match) in enumerate(entries):
        if match:
            end = entries[entry + 1][0] if entry + 1 < len(entries) else len(lines)
            yield match[1], match[2].partition(' #')[0].strip(), lines[index + 1:end]


def list_scalars(value, body):
    if value.startswith('[') and value.endswith(']'):
        items = value[1:-1].split(',')
    elif not value:
        items = re.findall(r'(?m)^ +-[ \t]+(.*)$', '\n'.join(body))
    else:
        items = []
    return [item.partition(' #')[0].strip().strip('"\047') for item in items]


def relative_config(value, manifest):
    if not re.fullmatch(r'[\w./-]{1,160}', value) or value.startswith('/'):
        return None
    path = posixpath.normpath(posixpath.join(posixpath.dirname(manifest), value))
    return None if path == '..' or path.startswith('../') else path


def compose_architecture(content, source):
    definitions = {}
    dependencies = []
    blocks = list(mapping_blocks(content.splitlines()))
    anchors = {value[1:]: {key: item for key, item, _ in mapping_blocks(body)}
               for _, value, body in blocks if re.fullmatch(r'&[\w.-]+', value)}
    for key, value, body in blocks:
        if key != 'services' or (value and not value.startswith(('#', '&'))):
            continue
        for service, _, fields in mapping_blocks(body):
            definition = {'source': source, 'ports': [], 'exposedPorts': [], 'networks': [], 'profiles': [], 'mounts': []}
            definitions[service] = definition
            for field, value, items in mapping_blocks(fields):
                scalar = value.strip('"\047')
                if field == 'depends_on':
                    targets = [(target, None) for target in list_scalars(value, items) if re.fullmatch(SERVICE_KEY, target)]
                    for target, _, options in mapping_blocks(items):
                        condition = next((option for key, option, _ in mapping_blocks(options) if key == 'condition'), None)
                        targets.append((target, condition if condition in {'service_started', 'service_healthy',
                                                                          'service_completed_successfully'} else None))
                    dependencies.extend((service, target, condition) for target, condition in targets)
                elif field == 'image' and re.fullmatch(r'[\w./:@-]{1,160}', scalar):
                    definition['image'] = scalar
                elif field == 'build':
                    options = {key: item.strip('"\047') for key, item, _ in mapping_blocks(items)}
                    inherited = anchors.get(options.get('<<', '').removeprefix('*'), {})
                    context = relative_config(options.get('context', inherited.get('context', scalar or '.')), source)
                    target = options.get('target', '')
                    dockerfile = relative_config(options.get('dockerfile', 'Dockerfile'),
                                                 posixpath.join(context, '_')) if context else None
                    if context:
                        definition['buildContext'] = context
                    if re.fullmatch(SERVICE_KEY, target):
                        definition['buildTarget'] = target
                    if dockerfile:
                        definition['dockerfile'] = dockerfile
                elif field in {'ports', 'expose'}:
                    ports = [match[1] for port in list_scalars(value, items)
                             if (match := re.fullmatch(r'(?:[0-9.]+:)?((?:[0-9]{1,5}:)?[0-9]{1,5}(?:/(?:tcp|udp))?)', port))]
                    port_field = 'ports' if field == 'ports' else 'exposedPorts'
                    definition[port_field] = list(dict.fromkeys(ports))[:12]
                elif field in {'networks', 'profiles'}:
                    names = list_scalars(value, items)
                    if field == 'networks':
                        names.extend(key for key, _, _ in mapping_blocks(items))
                    definition[field] = sorted({name for name in names if re.fullmatch(SERVICE_KEY, name)})[:10]
                elif field == 'volumes':
                    for mount in list_scalars(value, items):
                        local = mount.split(':', 1)[0]
                        if local.startswith(('./', '../')) and (path := relative_config(local, source)):
                            definition['mounts'].append(path)
    return definitions, dependencies


def dockerfile_proxy_configs(content):
    stage = None
    mappings = {}
    for line in content.splitlines():
        match = re.match(r'^\s*FROM\s+.+?\s+AS\s+([\w.-]+)\s*$', line, re.I)
        if match:
            stage = match[1]
        elif re.match(r'^\s*FROM\b', line, re.I):
            stage = None
        elif stage and (match := re.match(r'^\s*COPY\s+([\w./-]+)\s+\S+\s*$', line, re.I)):
            mappings.setdefault(stage, set()).add(match[1])
    return mappings

def proxy_architecture(content, source, services, owners):
    content = re.sub(r'(?m)^\s*#.*$', '', content)
    caddy = source.lower().endswith('caddyfile')
    haproxy = source.lower().endswith('.cfg')
    origin = 'Caddy' if caddy else 'HAProxy' if haproxy else 'Nginx'
    if origin == 'Nginx' and re.search(r'(?m)^\s*root\s+\S+\s*;', content):
        origin = 'Frontend (Nginx)'
    variables = dict(re.findall(r'(?m)^\s*set\s+(\$\w+)\s+(https?://[^\s;]+)\s*;', content))
    if caddy:
        groups = re.findall(r'(?m)^\s*reverse_proxy\s+([^\n{]+)', content)
        upstreams = [upstream for group in groups for upstream in group.split() if not upstream.startswith('@')]
    elif haproxy:
        upstreams = re.findall(r'(?m)^\s*server\s+\S+\s+(\S+)', content)
    else:
        upstreams = re.findall(r'(?m)^\s*proxy_pass\s+(\S+?)\s*;', content)
    targets = set()
    for upstream in upstreams:
        value = variables.get(upstream, upstream)
        protocol = 'TCP' if haproxy else 'HTTPS' if value.startswith('https://') else 'HTTP'
        address = value.removeprefix('http://').removeprefix('https://')
        # Limit the graph to named upstreams. URLs, credentials and substitutions stay on the host.
        match = re.fullmatch(rf'({SERVICE_KEY})(?::([0-9]{{1,5}}))?(?:/[^\s]*)?', address)
        if match and (match[1] in services or (match[2] and
                     (match[1].endswith('.internal') or ('.' not in match[1] and not match[1].isdigit())))):
            targets.add((match[1], protocol, match[2] or ''))
    origins = sorted(owners.get(source, ())) or [origin]
    return [{'from': origin, 'to': target, 'kind': 'proxy', 'source': source,
             'detail': f'{protocol} · {port}' if port else protocol}
            for origin in origins for target, protocol, port in sorted(targets) if origin != target]


def project_architecture(root, project_mount, project_name):
    folders, configs, connections = [], {}, []
    dom_documents, dom_entrypoints = [], []
    dom_manifests, dom_shells, dockerfiles = {}, {}, {}
    code_sources = {'api': [], 'serverFunction': []}
    scanned_directories = 0
    scanned_sources = 0
    static_site = False
    starter_page = False
    partial = False

    def scan(directory, prefix='', depth=0):
        nonlocal partial, static_site, starter_page, scanned_directories, scanned_sources
        scanned_directories += 1
        try:
            entries = list_directory(directory, protected=True)
        except (OSError, FileError):
            partial = True
            return
        parts = set(prefix.split('/'))
        inspect_code = bool(parts & {'src', 'app', 'frontend', 'client', 'web', 'services', 'queries', 'pages', 'routes'})
        for entry in entries:
            name = entry['name']
            if name.startswith('.') or name in ARCHITECTURE_IGNORED:
                continue
            path = prefix + name
            if entry['kind'] == 'directory':
                description = ARCHITECTURE_ROLES.get(name.lower())
                if name == 'supabase' and prefix.endswith('services/'):
                    description = 'Подключение к Supabase'
                if description or depth == 0:
                    if len(folders) < 60:
                        folders.append({'path': path, 'description': description})
                    else:
                        partial = True
                depth_limit = 5 if parts & {'source', 'stack', 'apps', 'packages'} else 3
                if depth < depth_limit and (name in ARCHITECTURE_BRANCHES or path.startswith(('apps/', 'packages/'))
                                  or prefix in {'src/services/', 'services/'}
                                  or (name in {'public', 'shared', 'layouts'} and
                                      (not prefix or prefix in {'src/components/', 'frontend/', 'client/', 'web/'}))
                                  or (depth == 0 and name in {'docker', 'nginx', 'deploy', 'infra', 'config'})):
                    if scanned_directories >= 48:
                        partial = True
                        continue
                    try:
                        with ExitStack() as stack:
                            child = child_directory(stack, directory, name, project_mount)
                            scan(child, path + '/', depth + 1)
                    except (OSError, FileError):
                        partial = True
            elif name == 'index.html' and (not prefix or parts & {'src', 'frontend', 'client', 'web', 'public', 'apps'}):
                static_site = static_site or not prefix
                if len(dom_documents) < 8:
                    try:
                        content, _, _ = read_text(directory, name, project_mount)
                        if not prefix:
                            starter_page = content.encode('utf-8') == project_page(project_name)
                        document = html_dom(path, content)
                        if document:
                            dom_documents.append(document)
                    except (OSError, FileError):
                        partial = True
            elif name == 'package.json' and len(dom_manifests) < 16:
                try:
                    dom_manifests[path], _, _ = read_text(directory, name, project_mount)
                except (OSError, FileError):
                    partial = True
            elif DOM_CONFIG.fullmatch(name):
                dom_entrypoints.append(path)
            elif not prefix and name in DOM_ROOT_FILES:
                dom_entrypoints.append(path)
            elif name == 'Dockerfile' and len(dockerfiles) < 12:
                try:
                    content, _, _ = read_text(directory, name, project_mount)
                    dockerfiles[path] = dockerfile_proxy_configs(content)
                except (OSError, FileError):
                    partial = True
            elif COMPOSE_CONFIG.fullmatch(name) or (PROXY_CONFIG.fullmatch(name)
                                                   and (name.lower().endswith('caddyfile') or 'nginx' in path.lower()
                                                        or 'proxy' in parts or ('docker' in parts and name.endswith('.cfg')))):
                if len(configs) >= 16:
                    partial = True
                    continue
                try:
                    configs[path], _, _ = read_text(directory, name, project_mount)
                except (OSError, FileError):
                    partial = True
            elif inspect_code and SOURCE_FILE.fullmatch(name) and not name.endswith(('.server.ts', '.server.js', '.gen.ts')):
                if scanned_sources >= 160:
                    partial = True
                    continue
                scanned_sources += 1
                try:
                    content, _, _ = read_text(directory, name, project_mount)
                except (OSError, FileError):
                    partial = True
                    continue
                if API_REQUEST.search(content):
                    code_sources['api'].append(path)
                if '@tanstack/react-start' in content and re.search(r'\bcreateServerFn\s*\(', content):
                    code_sources['serverFunction'].append(path)
                if name in DOM_ROOT_FILES:
                    dom_entrypoints.append(path)
                shell = dom_shell(path, content)
                if shell is not None:
                    dom_shells[path] = shell

    scan(root)
    service_details = {}
    dependencies = []
    owners = {}
    for path, content in configs.items():
        if not COMPOSE_CONFIG.fullmatch(path.rsplit('/', 1)[-1]):
            continue
        definitions, links = compose_architecture(content, path)
        dependencies.extend((source, target, condition, path) for source, target, condition in links)
        for service, definition in definitions.items():
            mounts = definition.pop('mounts')
            build_stage = dockerfiles.get(definition.get('dockerfile'), {}).get(definition.get('buildTarget'), set())
            copied = {relative_config(path, posixpath.join(definition['buildContext'], '_')) for path in build_stage}
            for config in set(mounts) | copied:
                if config in configs:
                    owners.setdefault(config, set()).add(service)
            service_details.setdefault(service, []).append(definition)
    services = set(service_details)
    conditions = {'service_started': 'Запущен', 'service_healthy': 'Прошла проверка здоровья',
                  'service_completed_successfully': 'Завершился успешно'}
    for service, target, condition, path in dict.fromkeys(dependencies):
        if target in services and service != target:
            connections.append({'from': service, 'to': target, 'kind': 'dependency', 'source': path,
                                **({'detail': conditions[condition]} if condition else {})})
    for path, content in configs.items():
        if PROXY_CONFIG.fullmatch(path.rsplit('/', 1)[-1]):
            connections.extend(proxy_architecture(content, path, services, owners))
    for kind, sources in code_sources.items():
        target = '/api' if kind == 'api' else 'Серверные функции'
        connections.extend({'from': 'Код приложения', 'to': target, 'kind': kind, 'source': source}
                           for source in sources[:8])
    dom_entries = framework_dom(dom_manifests, dom_entrypoints, dom_shells) + dom_documents
    if starter_page and (services or any(entry['path'] != 'index.html' for entry in dom_entries)):
        dom_entries = [entry for entry in dom_entries if entry['path'] != 'index.html']
        static_site = False
    if static_site:
        connections.append({'from': 'Браузер', 'to': 'index.html', 'kind': 'static', 'source': 'index.html'})
    connections.sort(key=lambda link: (link['kind'] == 'dependency', not link['from'].startswith('Frontend')))
    return {'folders': folders, 'services': sorted(services)[:60], 'connections': connections[:60],
            'partial': partial or len(services) > 60 or len(connections) > 60, 'dom': dom_entries[:8],
            'serviceDetails': {service: service_details[service][:6] for service in sorted(services)[:60]}}
