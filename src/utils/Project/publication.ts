const managedPublicProjects = new Set(['dev-check', 'photobank', 'spief_connect'])
export const publicProjectAddress = '5.17.30.163'

export function publicProjectLabel(name: string) {
  return name.replaceAll('_', '-')
}

export function publicProjectUrl(name: string) {
  return `https://${publicProjectLabel(name)}.app.devcheck.ru/`
}

export function isManagedPublicProject(name: string) {
  return managedPublicProjects.has(name)
}

export function parsePublicationPort(input: unknown) {
  if (typeof input !== 'string' || !/^[0-9]{1,5}$/.test(input)) return null
  const port = Number(input)
  return port >= 1024 && port <= 65535 ? port : null
}

export function projectPublicationUrl(port: number) {
  return `https://192.168.10.250:${port}/`
}
