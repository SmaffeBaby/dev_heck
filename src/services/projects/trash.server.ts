import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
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
  const result = (value: TrashResult) => sessionRedirect(`/trash?result=${value}`)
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
    const { code } = await runRemotePython('dev', 'dev-trash.py', [action, ...selected], { timeout: 40 })
    if (code === 3) return result('changed')
    if (code === 4) return result('mounted')
    if (action === 'restore' && code === 5) return result('conflict')
    if (code !== 0) return result('unavailable')
    if (action === 'restore') {
      invalidateInventory()
      return result('restored')
    }
    return result(action === 'empty' ? 'emptied' : 'deleted')
  } catch {
    return result('unavailable')
  }
}
