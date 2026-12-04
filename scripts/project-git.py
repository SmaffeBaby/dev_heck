import json
import re
import subprocess
import sys
from pathlib import Path


GITHUB_REMOTE = re.compile(
    r'(?:https?://(?:[^/@\s]+@)?github\.com/|ssh://git@github\.com(?::22)?/|git@github\.com:)'
    r'([a-z0-9][a-z0-9-]{0,38})/([a-z0-9_.-]{1,100}?)(?:\.git)?/?',
    re.IGNORECASE | re.ASCII,
)


def github_repository(directory):
    git_dir = directory / '.git'
    config = git_dir / 'config'
    if git_dir.is_symlink() or config.is_symlink() or not config.is_file() or config.stat().st_size > 131072:
        return None
    result = subprocess.run(
        ['git', 'config', '--no-includes', '--file', str(config), '--get-regexp', r'^remote\..*\.url$'],
        capture_output=True, text=True, errors='replace', timeout=2,
    )
    remotes = [line.partition(' ') for line in result.stdout.splitlines()]
    for key, _, remote in sorted(remotes, key=lambda row: row[0] != 'remote.origin.url'):
        if match := GITHUB_REMOTE.fullmatch(remote.strip()):
            return '/'.join(match.groups())
    return None


def main():
    environment, name = sys.argv[1:]
    home = Path.home()
    if environment == 'dev' and 2 <= len(name) <= 48 and re.fullmatch(r'[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*', name):
        root = home / 'dev-projects' / name
        if root.parent.is_symlink():
            return 3
    elif environment == 'crm' and name == 'magnat':
        root = home / name
    else:
        return 3
    if root.is_symlink() or not root.is_dir():
        return 3

    repositories = {}
    children = sorted(item for item in root.iterdir() if not item.name.startswith('.')
                      and not item.is_symlink() and item.is_dir())
    for directory in [root, *children]:
        try:
            if remote := github_repository(directory):
                repositories.setdefault(remote.lower(), remote)
        except (OSError, subprocess.SubprocessError):
            continue
        if len(repositories) == 8:
            break
    print(json.dumps(list(repositories.values())))
    return 0


if __name__ == '__main__':
    sys.exit(main())
