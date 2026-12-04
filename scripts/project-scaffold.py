import os
import subprocess
import tempfile
from pathlib import Path


TEMPLATE = '''<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>__PROJECT__</title>
  <style>
    body { font: 16px system-ui, sans-serif; color: #18304c; background: #f0f5fa; margin: 0; }
    main { max-width: 640px; margin: 15vh auto; padding: 32px; }
    h1 { margin: 0 0 12px; font-size: clamp(32px, 8vw, 56px); overflow-wrap: anywhere; }
    p { margin: 0; }
  </style>
</head>
<body>
  <main><h1>__PROJECT__</h1><p>Стартовая страница проекта работает.</p></main>
</body>
</html>
'''


def project_page(name):
    return TEMPLATE.replace('__PROJECT__', name).encode('utf-8')


def create(root, name):
    target = root / name
    with tempfile.TemporaryDirectory(prefix='.dev-check-', dir=root) as directory:
        staging = Path(directory) / 'project'
        staging.mkdir(mode=0o755)
        with (staging / 'index.html').open('xb') as file:
            file.write(project_page(name))
        os.chmod(staging / 'index.html', 0o644)
        result = subprocess.run(['mv', '-nT', '--', str(staging), str(target)], check=False)
        if os.path.lexists(target) and staging.exists():
            return 3
        return result.returncode
