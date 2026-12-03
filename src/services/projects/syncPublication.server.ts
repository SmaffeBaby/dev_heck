import { parsePublicationPort } from '../../utils/Project/publication'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { readPublicationPorts } from './publicationPorts.server'

export async function syncPublication(name: string, checking: () => void) {
  const routes = await readPublicationPorts('routes')
  if (!routes) return 'Контейнер запущен. Не удалось проверить маршрут сайта на CRM.'
  if (!routes.has(name)) return

  checking()
  try {
    const source = await runRemotePython('dev', 'dev-projects.py', ['publication-binding', name], {
      timeout: 12, passSudoPassword: true,
    })
    if (source.code !== 0) throw new Error('Publication binding unavailable')
    const { port, digest } = JSON.parse(source.output)
    const normalized = typeof port === 'number' ? parsePublicationPort(String(port)) : null
    if (normalized === null || typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)) {
      throw new Error('Invalid publication binding')
    }

    const { code } = await runRemotePython('crm', 'publish-project.py', ['rebind', name, String(normalized), digest], {
      timeout: 100, passSudoPassword: true,
    })
    if (code === 0 || code === 10) return
    if (code === 9) return 'Контейнер запущен и маршрут Caddy обновлён. Не удалось открыть сайт через Windows Server.'
  } catch {
    // Keep the container result and report the separate publication check as failed.
  }
  return 'Контейнер запущен. Не удалось обновить или подтвердить адрес сайта.'
}
