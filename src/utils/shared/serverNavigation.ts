import type { Inventory } from '../../types/shared/inventory'
import { projectWebsite } from '../Dashboard/projectWebsite'

export function serverNavigation({ hosts, certificates }: Pick<Inventory, 'hosts' | 'certificates'>) {
  return hosts.map(({ id, label, hostname, available, projects }) => ({
    id, label, hostname, available,
    projects: projects.map(project => {
      const website = projectWebsite(id, project, certificates)
      return { name: project.name, websiteUrl: website?.label === 'Сайт' ? website.url : undefined }
    }).sort((a, b) => a.name.localeCompare(b.name, 'ru', { sensitivity: 'base' })),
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
    const projects = server.projects.filter(project => normalizeServerSearch(project.name).includes(query))
    return projects.length ? [{ ...server, projects }] : []
  })
}
