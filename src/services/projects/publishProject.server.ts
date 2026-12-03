import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { parsePublicationPort, projectPublicationUrl } from '../../utils/Project/publication'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'

const publicationErrors: Record<number, { error: string; status: number }> = {
  4: { error: 'Caddy не получил стартовую страницу проекта с этого порта.', status: 422 },
  5: { error: 'Не удалось подготовить или проверить маршрут в Caddy. Конфигурация не применена.', status: 409 },
  6: { error: 'Проверка опубликованной страницы не прошла. Предыдущая конфигурация восстановлена.', status: 502 },
  7: { error: 'Уже выполняется другая публикация. Попробуйте ещё раз через несколько секунд.', status: 409 },
  8: { error: 'Публикация прервалась, автоматический откат не завершился. Проверьте конфигурацию Caddy на CRM.', status: 502 },
}

function reply(body: { error: string } | { published: true; url: string } | { awaitingForwarding: true; port: number }, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function handlePublishProject(request: Request, name: string) {
  if (!isSameOriginForm(request)) return reply({ error: 'Запрос отклонён.' }, 403)
  if (!await getCurrentUser()) return reply({ error: 'Войдите в dev_check и повторите публикацию.' }, 401)
  if (!isProjectName(name)) return reply({ error: 'Проект не найден.' }, 404)

  const form = await request.formData().catch(() => null)
  const port = parsePublicationPort(form?.get('port'))
  if (port === null) {
    return reply({ error: 'Введите номер порта от 1024 до 65535.' }, 400)
  }
  if (port === 8443) return reply({ error: 'Порт 8443 используется Photobank.' }, 409)
  const normalizedPort = String(port)

  try {
    const source = await runRemotePython('dev', 'dev-projects.py', ['publication-source', name, normalizedPort], {
      timeout: 10, passSudoPassword: true,
    })
    if (source.code === 3) {
      return reply({ error: 'Этот порт не привязан к контейнеру проекта. Проверьте запуск контейнера и номер порта в шаге 1.' }, 422)
    }
    if (source.code === 4) return reply({ error: 'Стартовая страница проекта недоступна на Dev.' }, 422)
    const digest = source.output.trim()
    if (source.code !== 0 || !/^[a-f0-9]{64}$/.test(digest)) throw new Error('Publication source unavailable')

    const { code, output } = await runRemotePython('crm', 'publish-project.py', [name, normalizedPort, digest], {
      timeout: 100, passSudoPassword: true,
    })
    const publicPort = parsePublicationPort(output.trim().split('\n').at(-1))
    if (code === 0) {
      if (publicPort === null) throw new Error('Public port unavailable')
      invalidateInventory()
      return reply({ published: true, url: projectPublicationUrl(publicPort) }, 200)
    }
    if (code === 9 && publicPort !== null) return reply({ awaitingForwarding: true, port: publicPort }, 424)
    const failure = publicationErrors[code]
    if (failure) return reply({ error: failure.error }, failure.status)
  } catch {
    return reply({ error: 'Не удалось подтвердить публикацию. Проверьте номер порта и повторите попытку.' }, 503)
  }
  return reply({ error: 'CRM не смогла выполнить публикацию. Повторите попытку позже.' }, 503)
}
