import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { parsePublicationPort } from '../../utils/Project/publication'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import { emptyTrashConfirmation, trashProjectName, type TrashEntry, type TrashResult } from '../../utils/Trash/trash'

export async function readTrash(): Promise<TrashEntry[] | null> {
  try {
    const { code, output } = await runRemotePython('dev', 'dev-trash.py', ['list'], { timeout: 8 })
    if (code !== 0) return null
    return JSON.parse(output)
  } catch {
    return null
  }
}

export async function handleTrash(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  if (!await getCurrentUser()) return sessionRedirect('/login')
  const releasedPorts: number[] = []
  const result = (value: TrashResult) => request.headers.get('Accept') === 'application/json'
    ? Response.json({ result: value, releasedPorts }, { headers: { 'Cache-Control': 'private, no-store' } })
    : sessionRedirect(`/trash?result=${value}`)
  const form = await request.formData().catch(() => null)
  const action = form?.get('action')
  const confirmation = form?.get('confirmation')
  const selected = form?.getAll('entry') ?? []
  const valid = selected.every((entry): entry is string => trashProjectName(entry) !== null)
  if (!valid || !selected.length || (action !== 'restore' && action !== 'purge' && action !== 'empty')) return result('changed')
  if (action !== 'empty' && selected.length !== 1) return result('changed')
  const expected = action === 'empty' ? emptyTrashConfirmation : trashProjectName(selected[0])
  if (action !== 'restore' && confirmation !== expected) return result('confirmation')

  try {
    if (action !== 'restore' && form?.get('releasePorts') === 'yes') {
      const requested = form.getAll('release')
      if (!requested.length || new Set(requested).size !== requested.length) return result('portChanged')
      const preflight = await runRemotePython('dev', 'dev-trash.py', ['check-release', ...selected], { timeout: 10 })
      if (preflight.code === 3) return result('changed')
      if (preflight.code === 4) return result('mounted')
      if (preflight.code !== 0) return result('unavailable')
      const eligible = new Set<string>(JSON.parse(preflight.output))
      const routes: string[] = []
      const ports: number[] = []
      for (const entry of requested) {
        const [name, rawPort, extra] = typeof entry === 'string' ? entry.split(':') : []
        const port = parsePublicationPort(rawPort)
        if (!eligible.delete(name) || extra !== undefined || port === null || port === 8443 || ports.includes(port)) {
          return result('portChanged')
        }
        routes.push(`${name}:${port}`)
        ports.push(port)
      }
      const { code } = await runRemotePython('crm', 'publish-project.py', ['release', ...routes], {
        timeout: 90, passSudoPassword: true,
      })
      if (code === 5) return result('portChanged')
      if (code !== 0) return result('portUnavailable')
      releasedPorts.push(...ports)
      invalidateInventory()
    }

    const { code } = await runRemotePython('dev', 'dev-trash.py', [action, ...selected], { timeout: 40 })
    if (code === 3) return result('changed')
    if (code === 4) return result('mounted')
    if (action === 'restore' && code === 5) return result('conflict')
    if (code !== 0) return result('unavailable')
    if (action === 'restore') {
      invalidateInventory()
      return result('restored')
    }
    invalidateInventory()
    return result(action === 'empty' ? 'emptied' : 'deleted')
  } catch {
    return result('unavailable')
  }
}
