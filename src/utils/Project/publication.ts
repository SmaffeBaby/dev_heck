const publicOrigin = 'https://192.168.10.250'
const devHost = '172.29.250.3'
const caddyFile = '/home/magnat/magnat/deploy/windows-server/Caddyfile'
const proxy = 'magnat-password-proxy-1'

export function getPublicationGuide(name: string) {
  const path = `/dev-projects/${name}/`
  const url = `${publicOrigin}${path}`
  const container = `dev-check-${name}`
  const localFile = `/home/devadmin/dev-projects/${name}/index.html`
  const start = [
    `test -f '${localFile}' && sudo docker run -d --name '${container}' --restart unless-stopped \\`,
    `  --label dev_check.project_path='/home/devadmin/dev-projects/${name}' \\`,
    `  --publish '${devHost}::80' \\`,
    `  --mount 'type=bind,source=${localFile},target=/usr/share/nginx/html/index.html,readonly' nginx:alpine`,
    `sudo docker port '${container}' 80/tcp`,
  ].join('\n')
  const candidate = [
    `sudo docker exec '${proxy}' wget -qO- 'http://${devHost}:PORT/' && \\`,
    `config='${caddyFile}' && candidate=$(mktemp) && \\`,
    'sudo cat "$config" > "$candidate" && nano "$candidate"',
  ].join('\n')
  const caddy = [
    `redir ${path.slice(0, -1)} ${path} 308`,
    `handle_path ${path}* {`,
    '  header {',
    `    Content-Security-Policy "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"`,
    '    X-Content-Type-Options "nosniff"',
    '  }',
    `  reverse_proxy ${devHost}:PORT {`,
    '    header_up -Cookie',
    '    header_up -Authorization',
    '    header_down -Set-Cookie',
    '  }',
    '}',
  ].join('\n')
  const reload = [
    `sudo docker exec -i '${proxy}' caddy validate --config - --adapter caddyfile < "$candidate" && \\`,
    `sudo cp -n "$config" "$config.before-dev-check-${name}" && \\`,
    `sudo tee "$config" < "$candidate" > /dev/null && \\`,
    `sudo docker exec '${proxy}' caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile`,
  ].join('\n')
  const prompt = `Помоги вручную опубликовать только стартовую страницу проекта ${name} по адресу ${url}. Я работаю через Windows App и открываю PowerShell, затем SSH в Linux-ВМ. Сначала помоги проверить существующие настройки. Dev: ssh -p 2223 devadmin@192.168.10.250, внутренний адрес ${devHost}, HTML лежит в ${localFile}. CRM: ssh -p 2222 magnat@192.168.10.250, контейнер Caddy ${proxy}, конфигурация ${caddyFile}. Windows уже перенаправляет порт 443 в CRM. Используй действующий HTTPS-блок Caddy для 192.168.10.250 и тот же TLS-сертификат. Предложи отдельный статический контейнер с одним index.html, привязкой к внутреннему IP Dev и свободным портом. Покажи, как проверить порт из Caddy, сделать резервную копию, проверить и применить конфигурацию без изменения других маршрутов. Для нового пути используй CSP sandbox, исключи передачу Cookie и Authorization к статическому контейнеру и Set-Cookie в ответе. Не проси передавать приватные ключи или пароли в чат. Нужны команды по шагам и проверка результата.`
  return { url, start, candidate, caddy, reload, prompt }
}
