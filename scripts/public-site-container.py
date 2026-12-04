import subprocess
import time
from pathlib import Path


PUBLIC_SITES = Path('/etc/dev-check-public/sites')
PUBLIC_SITE_IMAGE = 'nginx:alpine'


def public_site_path(name):
    return PUBLIC_SITES / name.replace('_', '-')


def public_site_mounts(site):
    return [
        (site, '/publication', True),
        (site / 'nginx.conf', '/etc/nginx/conf.d/default.conf', True),
        (site / 'runtime', '/run/publication', False),
    ]


def public_site_container_options(project, site):
    mounts = (
        ('--mount', f'type=bind,source={source},target={destination}' + (',readonly' if readonly else ''))
        for source, destination, readonly in public_site_mounts(site)
    )
    return [
        '--restart', 'unless-stopped', '--network', 'none',
        '--label', f'dev_check.project_path={project}', '--label', 'dev_check.public_site=1',
        *(argument for mount in mounts for argument in mount),
        PUBLIC_SITE_IMAGE, '/bin/sh', '-c', 'rm -f /run/publication/site.sock && exec nginx -g "daemon off;"',
    ]


def public_site_responds(site, page):
    for _ in range(10):
        try:
            response = subprocess.run(
                ['curl', '--noproxy', '*', '--silent', '--fail', '--max-time', '2',
                 '--unix-socket', str(site / 'runtime' / 'site.sock'), 'http://localhost/'],
                capture_output=True, check=True, timeout=3,
            ).stdout
            if response == page:
                return True
        except subprocess.SubprocessError:
            pass
        time.sleep(0.3)
    return False
