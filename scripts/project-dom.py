import json
import posixpath
import re
from html.parser import HTMLParser


DOM_FRAMEWORKS = {
    '@tanstack/react-start': 'TanStack Start',
    'next': 'Next.js',
    'nuxt': 'Nuxt',
    '@sveltejs/kit': 'SvelteKit',
    '@remix-run/react': 'Remix',
    'astro': 'Astro',
}
DOM_CONFIG = re.compile(r'(?:next|nuxt|svelte|astro|remix)\.config\.(?:[cm]?js|[cm]?ts)$')
DOM_STYLE_IMPORT = re.compile(r'''['"]((?:\./|\.\./)[\w./-]+\.css)(?:\?[^'"]*)?['"]''')
DOM_ROOT_FILES = {'__root.ts', '__root.tsx', '__root.jsx', 'root.tsx', 'root.jsx', 'layout.tsx', 'layout.jsx',
                  'page.tsx', 'page.jsx', 'app.vue', '+page.svelte', 'index.astro'}


def dom_reference(value, fallback):
    if re.match(r'^https?://|^//', value, re.IGNORECASE):
        return 'Внешний ресурс'
    # Keep only a plain file path. Query strings, fragments and data URLs are never returned.
    path = re.split(r'[?#]', value.strip(), maxsplit=1)[0]
    return path if re.fullmatch(r'[\w./~@%-]{1,180}', path) else fallback


class DomDocument(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.resources = {}
        self.has_html = False
        self.inert = []

    def add(self, kind, value):
        resource = self.resources.setdefault(kind, {'items': [], 'count': 0})
        resource['count'] += 1
        if value not in resource['items'] and len(resource['items']) < 6:
            resource['items'].append(value)

    def handle_starttag(self, tag, attributes):
        self.has_html = True
        if tag in {'template', 'noscript'}:
            self.inert.append(tag)
        if self.inert:
            return
        attrs = {key: value or '' for key, value in attributes}
        if tag == 'script':
            self.script(attrs)
        elif tag == 'style':
            self.add('styles', 'Встроенные стили')
        elif tag == 'link':
            rel = attrs.get('rel', '').lower().split()
            if 'stylesheet' in rel and 'alternate' not in rel and 'disabled' not in attrs:
                self.add('styles', dom_reference(attrs.get('href', ''), 'Таблица стилей'))
            elif {'preload', 'modulepreload'} & set(rel) and 'href' in attrs:
                self.add('preload', dom_reference(attrs['href'], 'Предзагружаемый ресурс'))
        elif tag in {'img', 'iframe'} and (attrs.get('src') or attrs.get('srcset')):
            kind = 'lazy' if attrs.get('loading', '').lower() == 'lazy' else 'media'
            self.add(kind, dom_reference(attrs.get('src', ''), 'Изображение или фрейм'))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.inert and self.inert[-1] == tag:
            self.inert.pop()

    def script(self, attrs):
        mime = attrs.get('type', '').strip().lower().split(';')[0]
        if 'nomodule' in attrs or mime not in {'', 'module', 'text/javascript', 'application/javascript',
                                                'text/ecmascript', 'application/ecmascript'}:
            return
        src = attrs.get('src', '')
        if 'async' in attrs and (src or mime == 'module'):
            kind = 'asyncScripts'
        elif mime == 'module' or ('defer' in attrs and src):
            kind = 'deferredScripts'
        else:
            kind = 'blockingScripts'
        self.add(kind, dom_reference(src, 'Встроенный скрипт'))


def html_dom(path, content):
    document = DomDocument()
    try:
        document.feed(content)
        document.close()
    except (ValueError, AssertionError):
        return None
    if not document.has_html and not re.search(r'(?i)<!doctype\s+html\b', content):
        return None
    return {'path': path, 'kind': 'html', 'resources': document.resources}


def framework_dom(manifests, entrypoints, shells):
    result = []
    package_roots = sorted((posixpath.dirname(path) + '/' if '/' in path else '' for path in manifests),
                           key=len, reverse=True)

    def package_root(path):
        return next((root for root in package_roots if path.startswith(root)), None)

    for path, content in manifests.items():
        try:
            manifest = json.loads(content)
        except (ValueError, RecursionError):
            continue
        if not isinstance(manifest, dict):
            continue
        def dependencies(section):
            group = manifest.get(section)
            return group.keys() if isinstance(group, dict) else ()
        declared = set(dependencies('dependencies')) | set(dependencies('devDependencies'))
        root = package_root(path)
        candidates = [entry for entry in entrypoints if package_root(entry) == root]
        shell = next((file for file in shells if package_root(file) == root), None)
        for dependency in sorted(DOM_FRAMEWORKS.keys() & declared):
            entry = next((item for item in candidates if item.endswith(('/__root.tsx', '/__root.ts', '/__root.jsx'))), None) \
                if dependency == '@tanstack/react-start' else next(iter(candidates), None)
            if not entry and not shell:
                continue
            resources = shells[shell] if shell else {}
            result.append({'path': entry or shell, 'shell': shell, 'kind': 'framework',
                           'framework': DOM_FRAMEWORKS[dependency], 'resources': resources})
    return result


def dom_shell(path, content):
    if not (re.search(r'<html(?:\s|>)', content) and re.search(r'<body(?:\s|>)', content)):
        return None
    resources = {}
    if re.search(r'<style(?:\s|>)|rel\s*=\s*[\'"]stylesheet[\'"]', content):
        styles = list(dict.fromkeys(posixpath.normpath(posixpath.join(posixpath.dirname(path), match))
                                    for match in DOM_STYLE_IMPORT.findall(content)))
        styles = [style for style in styles if not style.startswith('../')]
        resources['styles'] = {'items': styles[:6] or ['Стили в HTML-оболочке'], 'count': len(styles) or 1}
    if re.search(r'<Scripts(?:\s|/|>)', content):
        resources['deferredScripts'] = {'items': ['Клиентские скрипты маршрутов'], 'count': 1}
    return resources
