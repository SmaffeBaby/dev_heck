import { runRemotePython } from '../ssh/runRemotePython.server'
import { parsePublicationPort } from '../../utils/Project/publication'
import { isProjectName } from '../../utils/shared/projectName'

export async function readPublicationPorts(state: 'routes' | 'published') {
  try {
    const { code, output } = await runRemotePython('crm', 'publish-project.py', [state], {
      timeout: state === 'published' ? 22 : 8, passSudoPassword: true,
    })
    if (code !== 0) return null
    const routes: unknown = JSON.parse(output)
    if (!routes || typeof routes !== 'object' || Array.isArray(routes)) return null
    const ports = new Map<string, number>()
    for (const [name, value] of Object.entries(routes)) {
      const port = typeof value === 'number' ? parsePublicationPort(String(value)) : null
      if (!isProjectName(name) || port === null || port === 8443) return null
      ports.set(name, port)
    }
    return ports
  } catch {
    return null
  }
}
