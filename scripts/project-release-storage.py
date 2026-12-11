import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


RELEASE_REPOSITORIES = {
    ('dev', 'dev-check'): {'dev-check-production-frontend', 'dev-check-production-backend'},
    ('dev', 'photobank'): {'photobank-dev-frontend', 'photobank-dev-backend'},
    ('dev', 'spief_connect'): {'spief-connect-frontend', 'spief-connect-backend'},
    ('crm', 'magnat'): {'magnat-password-app'},
}
MAGNAT_DEPLOYMENT = Path('/var/lib/magnat-deploy')
RELEASE_TAG = re.compile(r'[0-9a-f]{7,40}(?:-[0-9a-f]{7,40})?|v?\d+\.\d+\.\d+(?:[-.][\w.-]+)?|release-[\w.-]+')
LOCAL_BUILD_CACHES = (
    '.buildx-cache', '.buildkit-cache', '.docker-cache', 'build-cache',
    '.next/cache', '.nuxt/cache', 'node_modules/.cache',
)


def release_storage_command(args, password=None, timeout=8):
    prefix = ['sudo', '-S', '-p', '', '--'] if password is not None else []
    return subprocess.run([*prefix, *args], input=password or '', capture_output=True,
                          text=True, errors='replace', timeout=timeout)


def magnat_current_release(password):
    marker = release_storage_command(['cat', '--', str(MAGNAT_DEPLOYMENT / 'last-successful.json')], password)
    if marker.returncode:
        return None
    try:
        version = json.loads(marker.stdout).get('sha')
    except (ValueError, AttributeError):
        return None
    return version if isinstance(version, str) and re.fullmatch(r'[0-9a-f]{40}', version) else None


def release_folders(path, roots, password, magnat_deployment=False):
    deployment = next((Path(root) for root in roots[1:] if Path(root).name == 'releases'), None)
    if path.parent == DEV_CHECK_RELEASES:
        deployment = DEV_CHECK_RELEASES
    if magnat_deployment:
        deployment = MAGNAT_DEPLOYMENT / 'revisions'
    directory = deployment or path / 'releases'
    if deployment is None and (directory.is_symlink() or not directory.is_dir()):
        return {}, None, deployment
    privileged = password if deployment is not None else None
    listing = release_storage_command(
        ['find', '-P', str(directory), '-mindepth', '1', '-maxdepth', '1', '-type', 'd',
         '!', '-name', '.*', '-printf', r'%f\0%T@\0'], privileged)
    if listing.returncode:
        raise RuntimeError('Release directories unavailable')
    fields = listing.stdout.split('\0')[:-1]
    folders = {name: (directory / name, float(modified)) for name, modified in zip(fields[::2], fields[1::2])}
    if magnat_deployment:
        return folders, magnat_current_release(password), deployment
    pointer = directory.parent / 'current'
    target = release_storage_command(['readlink', '--', str(pointer)], privileged)
    active = pointer.parent / target.stdout.rstrip('\n')
    current = active.name if not target.returncode and active.parent == directory and active.name in folders else None
    return folders, current, deployment


def release_directory_size(path, password=None):
    try:
        result = release_storage_command(['nice', '-n', '15', 'du', '-sx', '-B1', '--', str(path)], password)
        size = result.stdout.partition('\t')[0]
        if result.returncode == 0 and size.isdecimal():
            return int(size)
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def release_images(project, environment, folders, password):
    repositories = RELEASE_REPOSITORIES.get((environment, project), set())
    project_repositories = {project, project + '-frontend', project + '-backend'}
    result = docker(['image', 'ls', '--no-trunc', '--format', '{{.ID}}\t{{.Repository}}\t{{.Tag}}'], password)
    if result.returncode:
        raise RuntimeError('Docker images unavailable')
    images_by_release = {}
    for line in result.stdout.splitlines():
        image, repository, tag = line.split('\t')
        if ((repository in repositories and RELEASE_TAG.fullmatch(tag))
                or (tag in folders and repository in repositories | project_repositories)):
            images_by_release.setdefault(tag, {}).setdefault(image, f'{repository}:{tag}')
    image_ids = {image for refs in images_by_release.values() for image in refs}
    sizes = {}
    if image_ids:
        result = docker(['image', 'inspect', '--format', '{{.Id}}\t{{.Size}}', *sorted(image_ids)], password)
        for line in result.stdout.splitlines():
            image, size = line.split('\t')
            if size.isdecimal():
                sizes[image] = int(size)
    return {tag: [{'name': ref, 'bytes': sizes.get(image)} for image, ref in sorted(refs.items(), key=lambda item: item[1])]
            for tag, refs in images_by_release.items()}


def project_buildkit_cache(roots, password):
    result = docker(['buildx', 'du', '--format', 'json'], password, timeout=12)
    if result.returncode:
        return [], False
    roots = [root.rstrip('/') for root in roots]
    context = re.compile(r'(?:^|[\s\x22\x27=])(?:' + '|'.join(map(re.escape, roots)) + r')(?=/|[\s\x22\x27]|$)')
    cache = []
    for line in result.stdout.splitlines():
        record = json.loads(line)
        if not context.search(record.get('Description') or ''):
            continue
        size = re.fullmatch(r'([\d.]+)\s*([kKMGTPE]?B)', record.get('Size', ''))
        if size:
            power = ['', 'K', 'M', 'G', 'T', 'P', 'E'].index(size[2][:-1].upper())
            cache.append({'name': 'BuildKit ' + record['ID'], 'bytes': round(float(size[1]) * 1000 ** power), 'approximate': power > 0})
    return cache, True


def project_release_storage(path, roots, project, environment, password):
    magnat_deployment = (environment, project) == ('crm', 'magnat')
    folders, current, deployment = release_folders(path, roots, password, magnat_deployment)
    try:
        listed = docker(['version', '--format', '{{.Server.Version}}'])
        used_password = password if listed.returncode else None
    except (OSError, subprocess.SubprocessError):
        used_password = password
    images_available = True
    try:
        images = release_images(project, environment, folders, used_password)
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        images, images_available = {}, False
    cache_roots = {path}
    if current in folders:
        cache_roots.add(folders[current][0])
    cache_paths = {}
    for base in cache_roots:
        for name in LOCAL_BUILD_CACHES:
            candidate = base / name
            try:
                if candidate.is_dir() and candidate.resolve() == base.resolve() / name:
                    cache_paths[candidate] = None
            except (OSError, RuntimeError):
                continue
    if deployment is not None:
        privileged_cache_roots = {deployment.parent}
        if current in folders:
            privileged_cache_roots.add(folders[current][0])
        if magnat_deployment:
            privileged_cache_roots.add(path)
        for base in sorted(privileged_cache_roots):
            listing = release_storage_command(
                ['find', '-P', str(base), '-mindepth', '1', '-maxdepth', '2', '-type', 'd', '-printf', r'%P\0'], password)
            for name in listing.stdout.split('\0'):
                if name in LOCAL_BUILD_CACHES:
                    cache_paths[base / name] = password
    try:
        cache, buildkit_available = project_buildkit_cache([*roots, *([str(deployment)] if deployment else [])], used_password)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError):
        cache, buildkit_available = [], False

    tags = sorted(folders, key=lambda tag: (-folders[tag][1], tag))
    tags.extend(tag for tag in images if tag not in folders)
    if current in tags:
        tags.remove(current)
        tags.insert(0, current)
    paths = {folder: password if deployment is not None else None for folder, _ in folders.values()}
    paths.update(cache_paths)
    with ThreadPoolExecutor(max_workers=4) as pool:
        sizes = dict(zip(paths, pool.map(release_directory_size, paths, paths.values())))

    releases = []
    for tag in tags:
        directory = None
        if tag in folders:
            folder = folders[tag][0]
            directory = {'name': str(folder), 'bytes': sizes[folder]}
        releases.append({'version': tag, 'current': tag == current, 'directory': directory, 'images': images.get(tag, [])})
    cache.extend({'name': str(folder), 'bytes': sizes[folder], 'approximate': False} for folder in sorted(cache_paths))
    return {'releases': releases, 'caches': cache, 'imagesAvailable': images_available, 'buildkitAvailable': buildkit_available}
