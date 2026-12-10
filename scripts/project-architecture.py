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
PROXY_CONFIG = re.compile(r'(?:[\w.-]*Caddyfile|nginx\.conf|[\w.-]+\.conf)', re.ASCII | re.IGNORECASE)
SERVICE_KEY = r'[a-zA-Z0-9][a-zA-Z0-9_.-]*'
SOURCE_FILE = re.compile(r'[^.].*\.(?:[jt]sx?|vue|svelte)$')
API_REQUEST = re.compile(r'''\b(?:fetch|\$fetch|axios\.(?:get|post|put|patch|delete))\s*\(\s*['"`]/api(?:/|['"`])''')


def mapping_blocks(lines):
    """Read direct, plain-key mapping entries from a YAML block."""
    lines = [line for line in lines if line.strip() and not line.lstrip().startswith('#')]
    if not lines:
        return
    indent = min(len(line) - len(line.lstrip(' ')) for line in lines)
    entries = [(index, re.match(rf'^ {{{indent}}}({SERVICE_KEY}):(?: +|$)(.*)', line))
               for index, line in enumerate(lines)
               if len(line) - len(line.lstrip(' ')) == indent and not line.lstrip().startswith('- ')]
    for entry, (index, match) in enumerate(entries):
        if match:
            end = entries[entry + 1][0] if entry + 1 < len(entries) else len(lines)
            yield match[1], match[2].partition(' #')[0].strip(), lines[index + 1:end]


def compose_architecture(content, source):
    services = set()
    dependencies = []
    for key, value, body in mapping_blocks(content.splitlines()):
        if key != 'services' or (value and not value.startswith(('#', '&'))):
            continue
        for service, _, fields in mapping_blocks(body):
            services.add(service)
            for field, value, items in mapping_blocks(fields):
                if field != 'depends_on':
                    continue
                if value.startswith('[') and value.endswith(']'):
                    targets = [target.strip().strip("'\042") for target in value[1:-1].split(',')]
                elif not value or value.startswith('#'):
                    targets = [key for key, _, _ in mapping_blocks(items)]
                    targets += re.findall(rf"(?m)^ +-[ \t]+['\042]?({SERVICE_KEY})['\042]?(?:\s*#.*)?\s*$", '\n'.join(items))
                else:
                    continue
                dependencies.extend((service, target) for target in targets)
    return services, [
        {'from': service, 'to': target, 'kind': 'dependency', 'source': source}
        for service, target in dict.fromkeys(dependencies) if target in services and service != target
    ]


def proxy_architecture(content, source, services):
    content = re.sub(r'(?m)^\s*#.*$', '', content)
    caddy = source.lower().endswith('caddyfile')
    origin = 'Caddy' if caddy else 'Nginx'
    if not caddy and re.search(r'(?m)^\s*root\s+\S+\s*;', content):
        origin = 'Frontend (Nginx)'
    variables = dict(re.findall(r'(?m)^\s*set\s+(\$\w+)\s+(https?://[^\s;]+)\s*;', content))
    if caddy:
        groups = re.findall(r'(?m)^\s*reverse_proxy\s+([^\n{]+)', content)
        upstreams = [upstream for group in groups for upstream in group.split() if not upstream.startswith('@')]
    else:
        upstreams = re.findall(r'(?m)^\s*proxy_pass\s+(\S+?)\s*;', content)
    targets = set()
    for upstream in upstreams:
        address = variables.get(upstream, upstream).removeprefix('http://').removeprefix('https://')
        # Limit the graph to named upstreams. URLs, credentials and substitutions stay on the host.
        match = re.fullmatch(rf'({SERVICE_KEY})(?::[0-9]+)?(?:/[^\s]*)?', address)
        if match and (match[1] in services or (':' in address and '.' not in match[1] and not match[1].isdigit())):
            targets.add(match[1])
    return [{'from': origin, 'to': target, 'kind': 'proxy', 'source': source} for target in sorted(targets)]


def project_architecture(root, project_mount, project_name):
    folders, configs, connections = [], {}, []
    dom_documents, dom_entrypoints = [], []
    dom_manifests, dom_shells = {}, {}
    code_sources = {}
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
            elif COMPOSE_CONFIG.fullmatch(name) or (PROXY_CONFIG.fullmatch(name)
                                                   and (name.lower().endswith('caddyfile') or 'nginx' in path.lower()
                                                        or 'proxy' in parts)):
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
                    code_sources.setdefault('api', path)
                if '@tanstack/react-start' in content and re.search(r'\bcreateServerFn\s*\(', content):
                    code_sources.setdefault('serverFunction', path)
                if name in DOM_ROOT_FILES:
                    dom_entrypoints.append(path)
                shell = dom_shell(path, content)
                if shell is not None:
                    dom_shells[path] = shell

    scan(root)
    services = set()
    for path, content in configs.items():
        if COMPOSE_CONFIG.fullmatch(path.rsplit('/', 1)[-1]):
            declared, links = compose_architecture(content, path)
            services.update(declared)
            connections.extend(links)
    for path, content in configs.items():
        if PROXY_CONFIG.fullmatch(path.rsplit('/', 1)[-1]):
            connections.extend(proxy_architecture(content, path, services))
    for kind, source in code_sources.items():
        target = '/api' if kind == 'api' else 'Серверные функции'
        connections.append({'from': 'Код приложения', 'to': target, 'kind': kind, 'source': source})
    dom_entries = framework_dom(dom_manifests, dom_entrypoints, dom_shells) + dom_documents
    if starter_page and (services or any(entry['path'] != 'index.html' for entry in dom_entries)):
        dom_entries = [entry for entry in dom_entries if entry['path'] != 'index.html']
        static_site = False
    if static_site:
        connections.append({'from': 'Браузер', 'to': 'index.html', 'kind': 'static', 'source': 'index.html'})
    connections.sort(key=lambda link: (link['kind'] == 'dependency', not link['from'].startswith('Frontend')))
    return {'folders': folders, 'services': sorted(services)[:60], 'connections': connections[:60],
            'partial': partial or len(services) > 60 or len(connections) > 60, 'dom': dom_entries[:8]}
