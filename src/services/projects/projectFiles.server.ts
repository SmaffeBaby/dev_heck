import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError } from '../../utils/shared/sessionForm.server'

const maxFileBytes = 256 * 1024
const workerErrors: Record<number, [string, number]> = {
  3: ['Проект или файл уже недоступен.', 404],
  4: ['Этот путь недоступен в редакторе.', 400],
  5: ['Недостаточно прав для доступа к файлу.', 403],
  6: ['Файл изменился на сервере. Скопируйте свои правки и откройте файл заново.', 409],
  7: ['Редактор поддерживает текстовые файлы UTF-8 до 256 КиБ и каталоги до 1000 элементов.', 422],
}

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

  let input: string | undefined
  if (write) {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
      return sessionError('Ожидается JSON.', 415)
    }
    const payload = await request.json().catch(() => null)
    if (typeof payload?.content !== 'string' || Buffer.byteLength(payload.content) > maxFileBytes
        || typeof payload.revision !== 'string' || !/^[a-f0-9]{64}$/.test(payload.revision)) {
      return sessionError('Проверьте содержимое файла и его размер.', 400)
    }
    input = JSON.stringify({ content: payload.content, revision: payload.revision })
  }

  try {
    const { code, output } = await runRemotePython(environment === 'crm' ? 'crm' : 'dev',
      'project-files.py', [environment, project, action, path], { timeout: 10, input })
    if (code === 0) return Response.json(JSON.parse(output), { headers: { 'Cache-Control': 'private, no-store' } })
    if (workerErrors[code]) return sessionError(...workerErrors[code])
  } catch {
    // The response omits SSH details and remote file paths.
  }
  return sessionError('Не удалось получить доступ к файлам проекта.', 503)
}
