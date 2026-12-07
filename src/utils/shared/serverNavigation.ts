import type { Host } from '../../types/shared/inventory'

export function serverNavigation(hosts: Host[]) {
  return hosts.map(({ id, label, hostname, available, projects }) => ({
    id, label, hostname, available,
    projects: projects.map(project => project.name).sort((a, b) => a.localeCompare(b, 'ru', { sensitivity: 'base' })),
  }))
}

export type ServerNavigation = ReturnType<typeof serverNavigation>

export function normalizeServerSearch(value: string) {
  return value.toLocaleLowerCase('ru').replace(/[-_\s]+/g, ' ').trim()
}

export function filterServerNavigation(servers: ServerNavigation, query: string): ServerNavigation {
  if (!query) return servers
  return servers.flatMap(server => {
    const matchesServer = [server.label, server.hostname].some(name => normalizeServerSearch(name).includes(query))
    if (matchesServer) return [server]
    const projects = server.projects.filter(project => normalizeServerSearch(project).includes(query))
    return projects.length ? [{ ...server, projects }] : []
  })
}
