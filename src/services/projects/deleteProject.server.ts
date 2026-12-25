import { getCurrentUser } from '../auth/session'
import { backendJson } from '../backend/client.server'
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
    const result = await backendJson<'archived' | 'active' | 'unavailable' | 'notFound' | 'cleanupFailed'>(
      `/internal/dev-projects/${encodeURIComponent(name)}/archive`, {}, 90_000,
    )
    if (result === 'active' || result === 'unavailable') return failure(result)
    if (result === 'notFound') return sessionError('Проект не найден.', 404)
    if (result === 'cleanupFailed') {
      return sessionError('Каталог проекта недоступен. Не удалось снять публичную страницу. Повторите запрос или обратитесь к администратору.', 503)
    }
    return sessionRedirect(`/?tab=projects&removed=${name}#project-removed`)
  } catch {
    return failure('unavailable')
  }
}
