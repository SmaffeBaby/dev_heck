import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { forgetPublication } from './publicationJobs.server'
import type { DeleteProjectError } from '../../utils/Project/deleteProject'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'

export async function handleDeleteProject(request: Request, name: string) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  if (!await getCurrentUser()) return sessionRedirect('/login')
  if (!isProjectName(name)) return sessionError('Проект не найден.', 404)

  const failure = (error: DeleteProjectError) => sessionRedirect(`/projects/dev/${name}?deleteError=${error}`)
  const form = await request.formData().catch(() => null)
  if (form?.get('confirmation') !== name) return failure('confirmation')

  try {
    const { code } = await runRemotePython('dev', 'dev-projects.py', ['archive', name], { timeout: 14, passSudoPassword: true })
    if (code === 5) return failure('active')
    if (code !== 0 && code !== 4) return failure('unavailable')
    invalidateInventory()
    try {
      forgetPublication(name)
    } catch (error) {
      console.error('Could not clear the archived project publication:', error)
    }
    try {
      const cleanup = await runRemotePython('dev', 'publish-public-project.py', ['unpublish', name], {
        timeout: 55, passSudoPassword: true,
      })
      if (cleanup.code !== 0) throw new Error('Public publication cleanup failed')
    } catch {
      return sessionError('Каталог проекта недоступен. Не удалось снять публичную страницу. Повторите запрос или обратитесь к администратору.', 503)
    }
    if (code === 4) return sessionError('Проект не найден.', 404)
    return sessionRedirect(`/?removed=${name}#project-removed`)
  } catch {
    return failure('unavailable')
  }
}
