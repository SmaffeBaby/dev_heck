import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { isManagedPublicProject, publicProjectUrl } from '../../utils/Project/publication'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'

const publicationErrors: Record<number, { error: string; status: number }> = {
  3: { error: 'В каталоге проекта нужен обычный файл index.html размером до 64 КиБ.', status: 422 },
  4: { error: 'Публичная DNS-запись ещё не указывает на 5.17.30.163. Проверьте раздел DNS в Timeweb и повторите публикацию.', status: 409 },
  5: { error: 'Этот адрес уже назначен другому проекту.', status: 409 },
  6: { error: 'Не удалось применить конфигурацию публичного Caddy. Повторите попытку.', status: 502 },
  8: { error: 'Уже выполняется другая публикация. Повторите попытку через несколько секунд.', status: 409 },
}

function reply(body: { error: string } | { published: true; url: string } | { awaitingCertificate: true }, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function handlePublishProject(request: Request, name: string) {
  if (!isSameOriginForm(request)) return reply({ error: 'Запрос отклонён.' }, 403)
  if (!await getCurrentUser()) return reply({ error: 'Войдите в dev_check и повторите публикацию.' }, 401)
  if (!isProjectName(name)) return reply({ error: 'Проект не найден.' }, 404)
  if (isManagedPublicProject(name)) return reply({ error: 'Адрес этого сайта настроен администратором.' }, 409)

  try {
    const { code } = await runRemotePython('dev', 'publish-public-project.py', ['publish', name], {
      timeout: 82, passSudoPassword: true,
    })
    if (code === 0 || code === 7) {
      invalidateInventory()
      return code === 0 ? reply({ published: true, url: publicProjectUrl(name) }, 200) : reply({ awaitingCertificate: true }, 202)
    }
    const failure = publicationErrors[code]
    if (failure) return reply({ error: failure.error }, failure.status)
  } catch {
    // The operation may have completed before the SSH connection closed.
  }
  return reply({ error: 'Не удалось подтвердить публикацию. Повторите попытку.' }, 503)
}
