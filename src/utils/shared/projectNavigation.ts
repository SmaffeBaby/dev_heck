import type { Host } from '../../types/shared/inventory'

export function projectNavigation(hosts: Host[]) {
  return hosts.flatMap(host => host.projects.map(project => ({
    id: `${host.id}:${project.name}`,
    environment: host.id,
    label: project.name,
    description: host.label,
  }))).sort((a, b) => a.label.localeCompare(b.label, 'ru', { sensitivity: 'base' }))
}

export type ProjectNavigation = ReturnType<typeof projectNavigation>
