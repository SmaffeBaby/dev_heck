import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { isManagedPublicProject } from '../../utils/Project/publication'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'
import type { PublicationStatus } from '../../types/shared/publication'
import { enqueuePublication, publicationStatus } from './publicationJobs.server'

const observedPublications = new Map<string, number>()

function reply(body: { error: string } | { publication: PublicationStatus | null }, status: number) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function handlePublishProject(request: Request, name: string) {
  if (request.method === 'POST' && !isSameOriginForm(request)) return reply({ error: 'Запрос отклонён.' }, 403)
  if (!await getCurrentUser()) return reply({ error: 'Войдите в dev_check и повторите публикацию.' }, 401)
  if (!isProjectName(name)) return reply({ error: 'Проект не найден.' }, 404)
  if (isManagedPublicProject(name)) return reply({ error: 'Адрес этого сайта настроен администратором.' }, 409)

  try {
    if (request.method === 'GET') {
      const publication = publicationStatus(name)
      if (publication?.phase === 'published' && observedPublications.get(name) !== publication.startedAt) {
        observedPublications.set(name, publication.startedAt)
        invalidateInventory()
      }
      return reply({ publication }, 200)
    }
    const publication = enqueuePublication(name)
    return publication
      ? reply({ publication }, 202)
      : reply({ error: 'Уже выполняется публикация другого проекта с таким адресом.' }, 409)
  } catch {
    return reply({ error: 'Очередь публикации недоступна. Повторите попытку.' }, 503)
  }
}
