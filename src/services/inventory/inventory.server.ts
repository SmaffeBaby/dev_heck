import { runRemotePython } from '../ssh/runRemotePython.server'
import { readPublicationPorts } from '../projects/publicationPorts.server'
import { projectPublicationUrl } from '../../utils/Project/publication'
import { readCertificates } from './certificates.server'
import type { Host, Inventory } from '../../types/shared/inventory'

const environments = [
  { id: 'dev', label: 'Dev-projects', hostname: 'dev-ubuntu-01' },
  { id: 'crm', label: 'CRM', hostname: 'magnat-linux' },
] as const
const CACHE_MS = 20_000

let cache: Inventory | undefined
let pending: Promise<Inventory> | undefined
let revision = 0

async function collectInventory(): Promise<Inventory> {
  const hostChecks = environments.map(async (environment): Promise<Host> => {
    try {
      const { code, output } = await runRemotePython(environment.id, 'server-inventory.py', [environment.id], { timeout: 38, passSudoPassword: true })
      if (code !== 0) throw new Error('Inventory unavailable')
      const metrics: Omit<Host, 'id' | 'label'> = JSON.parse(output)
      return { ...environment, ...metrics }
    } catch {
      return { ...environment, available: false, disks: [], memory: null, cpuPercent: null, dockerPortsAvailable: false, projects: [] }
    }
  })
  const [hosts, certificates, published] = await Promise.all([
    Promise.all(hostChecks), readCertificates(), readPublicationPorts('published'),
  ])
  for (const host of hosts) {
    if (host.id !== 'dev') continue
    for (const project of host.projects) {
      const port = published?.get(project.name)
      if (port !== undefined) project.publishedUrl = projectPublicationUrl(port)
    }
  }
  return { updatedAt: new Date().toISOString(), hosts, certificates }
}

export function invalidateInventory() {
  revision++
  cache = undefined
  pending = undefined
}

export function readInventory() {
  if (cache && Date.now() - Date.parse(cache.updatedAt) < CACHE_MS) return Promise.resolve(cache)
  if (pending) return pending
  const currentRevision = revision
  pending = collectInventory().then(snapshot => {
    if (revision === currentRevision) cache = snapshot
    return snapshot
  }).finally(() => {
    if (revision === currentRevision) pending = undefined
  })
  return pending
}
