import { getCurrentUser } from '../auth/session'
import { backendRequest } from '../backend/client.server'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError } from '../../utils/shared/sessionForm.server'

export async function projectFiles(request: Request, environment: string, project: string) {
  const write = request.method === 'PUT'
  if (write && !isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  if (!await getCurrentUser()) return sessionError('Войдите в dev_check.', 401)
  if ((environment !== 'dev' || !isProjectName(project)) && (environment !== 'crm' || project !== 'magnat')) {
    return sessionError('Проект не найден.', 404)
  }

  const params = new URL(request.url).searchParams
  const path = params.get('path') ?? ''
  const action = write ? 'save' : params.get('action') ?? 'list'
  if (Buffer.byteLength(path) > 4096 || /[\u0000-\u001f\u007f]/.test(path)
      || (!write && action !== 'list' && action !== 'read')) {
    return sessionError('Укажите допустимый путь внутри проекта.', 400)
  }
  if (write && !request.headers.get('Content-Type')?.startsWith('application/json')) {
    return sessionError('Ожидается JSON.', 415)
  }
  const payload = write ? await request.json().catch(() => null) : null
  const content = typeof payload?.content === 'string' ? payload.content : undefined
  const revision = typeof payload?.revision === 'string' ? payload.revision : undefined
  if (write && (content === undefined || Buffer.byteLength(content) > 256 * 1024 || revision === undefined)) {
    return sessionError('Проверьте содержимое файла и его размер.', 400)
  }

  try {
    return await backendRequest(`/internal/projects/${environment}/${encodeURIComponent(project)}/files`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, path, content, revision }),
      signal: AbortSignal.timeout(22_000),
    })
  } catch {
    return sessionError('Не удалось получить доступ к файлам проекта.', 503)
  }
}
