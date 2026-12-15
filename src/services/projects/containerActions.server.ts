import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { backendRequest } from '../backend/client.server'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError } from '../../utils/shared/sessionForm.server'

async function authorize(environment: string, name: string) {
  if (!await getCurrentUser()) return sessionError('Войдите в dev_check.', 401)
  if ((environment === 'dev' && isProjectName(name)) || (environment === 'crm' && name === 'magnat')) return null
  return sessionError('Проект не найден.', 404)
}

export async function listProjectContainers(environment: string, name: string) {
  const denied = await authorize(environment, name)
  if (denied) return denied
  if (environment !== 'dev' && environment !== 'crm') return sessionError('Проект не найден.', 404)
  try {
    const result = await runRemotePython(environment, 'container-actions.py', [environment, name, 'list'], {
      timeout: 45, passSudoPassword: true,
    })
    if (result.code === 3) return sessionError('Проект не найден.', 404)
    if (result.code === 0) {
      return Response.json(JSON.parse(result.output), { headers: { 'Cache-Control': 'private, no-store' } })
    }
  } catch {
    // Docker and SSH errors are reported as an unavailable container list.
  }
  return sessionError('Не удалось получить список контейнеров.', 503)
}

export async function changeProjectContainers(request: Request, environment: string, name: string) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  const denied = await authorize(environment, name)
  if (denied) return denied
  if (environment !== 'dev' && environment !== 'crm') return sessionError('Проект не найден.', 404)

  const input = await request.json().catch(() => null)
  try {
    const response = await backendRequest(`/internal/projects/${environment}/${encodeURIComponent(name)}/containers`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    })
    if (response.status === 400 || response.status === 422) {
      await response.body?.cancel()
      return sessionError('Проверьте выбранные контейнеры.', 400)
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      return sessionError('Не удалось запустить операцию с контейнерами.', 503)
    }
    return new Response(response.body, { headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    } })
  } catch {
    return sessionError('Не удалось запустить операцию с контейнерами.', 503)
  }
}
