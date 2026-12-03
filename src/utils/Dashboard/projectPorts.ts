import type { CertificateCheck, Host } from '../../types/shared/inventory'

export type PortView = 'published' | 'internal'

interface ProjectPort {
  project: string
  projectKey: string
  location: string
  service: string
  protocol: string
  port: number
  addresses: string[]
  target?: number
}

export function projectPorts(hosts: Host[], certificates: CertificateCheck[], view: PortView) {
  const rows: ProjectPort[] = []
  const labels = new Map(certificates.map(endpoint => [`${endpoint.environment}:${endpoint.projectName}`, endpoint.project]))

  for (const host of hosts) {
    for (const project of host.projects) {
      for (const service of project.services) {
        for (const [socket, bindings] of Object.entries(service.ports)) {
          const [target, protocol] = socket.split('/')
          const projectKey = `${host.id}:${project.name}`
          const common = { projectKey, project: labels.get(projectKey) ?? project.name, location: host.label, service: service.name, protocol }
          if (view === 'internal') {
            rows.push({ ...common, port: Number(target), addresses: [] })
            continue
          }
          const published = new Map<number, Set<string>>()
          for (const binding of bindings ?? []) {
            const port = Number(binding.HostPort)
            if (!published.has(port)) published.set(port, new Set())
            published.get(port)?.add(binding.HostIp)
          }
          for (const [port, addresses] of published) {
            rows.push({ ...common, port, addresses: [...addresses].sort(), target: Number(target) })
          }
        }
      }
    }
  }

  if (view === 'published') {
    for (const endpoint of certificates) {
      if (!endpoint.certificate) continue
      const { hostname, port } = new URL(endpoint.url)
      rows.push({
        projectKey: `${endpoint.environment}:${endpoint.projectName}`,
        project: endpoint.project,
        location: endpoint.scope,
        service: 'HTTPS-прокси',
        protocol: 'tcp',
        port: Number(port || 443),
        addresses: [hostname],
      })
    }
  }

  return rows.sort((a, b) => a.port - b.port || a.project.localeCompare(b.project) || a.service.localeCompare(b.service))
}
