const devHost = '172.29.250.3'

export function parsePublicationPort(input: unknown) {
  if (typeof input !== 'string' || !/^[0-9]{1,5}$/.test(input)) return null
  const port = Number(input)
  return port >= 1024 && port <= 65535 ? port : null
}

export function projectPublicationUrl(port: number) {
  return `https://192.168.10.250:${port}/`
}

export function getWindowsForwardingCommands(input: string) {
  const port = parsePublicationPort(input)
  return [
    port !== null && port !== 8443 ? `$port = ${port}` : "$port = Read-Host 'Порт из шага 1'",
    'netsh interface portproxy add v4tov4 listenaddress=192.168.10.250 "listenport=$port" connectaddress=172.29.250.2 connectport=443',
    'New-NetFirewallRule -Name "dev-check-https-$port" -DisplayName "dev_check HTTPS $port" -Direction Inbound -Action Allow -Protocol TCP -LocalAddress 192.168.10.250 -LocalPort $port -RemoteAddress 192.168.10.0/24',
  ].join('\n')
}

export function getPublicationGuide(name: string) {
  const container = `dev-check-${name}`
  const localFile = `/home/devadmin/dev-projects/${name}/index.html`
  const start = [
    `test -f '${localFile}' && sudo docker run -d --name '${container}' --restart unless-stopped \\`,
    `  --label dev_check.project_path='/home/devadmin/dev-projects/${name}' \\`,
    `  --publish '${devHost}::80' \\`,
    `  --mount 'type=bind,source=${localFile},target=/usr/share/nginx/html/index.html,readonly' nginx:alpine`,
    `sudo docker port '${container}' 80/tcp`,
  ].join('\n')
  return { start }
}
