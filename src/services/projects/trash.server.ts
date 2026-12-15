import { getCurrentUser } from '../auth/session'
import { backendJson } from '../backend/client.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import type { TrashEntry, TrashResult } from '../../utils/Trash/trash'

type TrashResponse = { result: TrashResult; releasedPorts: number[] }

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
  const form = await request.formData().catch(() => null)
  const field = (name: string) => {
    const value = form?.get(name)
    return typeof value === 'string' ? value : ''
  }
  const list = (name: string) => (form?.getAll(name) ?? []).map(value => typeof value === 'string' ? value : '')
  const result = await backendJson<TrashResponse>('/internal/trash', {
    action: field('action'), confirmation: field('confirmation'), selected: list('entry'),
    releasePorts: field('releasePorts') === 'yes', release: list('release'),
  }, 180_000).catch((): TrashResponse => ({ result: 'unavailable', releasedPorts: [] }))
  return request.headers.get('Accept') === 'application/json'
    ? Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } })
    : sessionRedirect(`/trash?result=${result.result}`)
}
