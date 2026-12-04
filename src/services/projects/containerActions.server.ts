import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { syncPublication } from './syncPublication.server'
import type { ContainerProgressEvent } from '../../types/shared/containerActions'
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
  const action = input?.action
  const scope = input?.scope
  const ids = input?.ids
  if ((action !== 'start' && action !== 'stop' && action !== 'rebuild') || !Array.isArray(ids)
      || (scope !== 'all' && scope !== 'selected') || (scope === 'all' && ids.length !== 0)
      || (action === 'rebuild' && scope !== 'selected')
      || (scope === 'selected' && (ids.length < 1 || ids.length > 128 || new Set(ids).size !== ids.length))
      || !ids.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))) {
    return sessionError('Проверьте выбранные контейнеры.', 400)
  }

  const encoder = new TextEncoder()
  let open = true
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: ContainerProgressEvent) => {
        if (open) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
      }
      let terminal = false
      let completed: Extract<ContainerProgressEvent, { type: 'complete' }> | undefined
      let publicationContainerStarted = false
      let rebuiltPublicSite: Extract<ContainerProgressEvent, { type: 'result' }> | undefined
      const heartbeat = setInterval(() => {
        if (open) controller.enqueue(encoder.encode(': heartbeat\n\n'))
      }, 5000)
      void runRemotePython(environment, 'container-actions.py', [environment, name, action, scope, ...ids], {
        timeout: 1800,
        passSudoPassword: true,
        onLine(line) {
          if (terminal) return
          try {
            const event: ContainerProgressEvent = JSON.parse(line)
            if (event.type === 'result' && event.name === `dev-check-${name}` && event.state === 'running'
                && (event.outcome === 'done' || event.outcome === 'skipped')) {
              publicationContainerStarted = true
            }
            if (environment === 'dev' && action === 'rebuild' && event.type === 'result'
                && event.name === `dev-check-site.${name}` && event.outcome === 'done' && event.state === 'running') {
              rebuiltPublicSite = event
              return
            }
            if (event.type === 'complete') {
              completed = event
              terminal = true
              return
            }
            send(event)
            if (event.type === 'error') terminal = true
          } catch {
            // Only structured progress emitted by the worker is forwarded.
          }
        },
      }).then(async () => {
        if (!completed) return
        if (rebuiltPublicSite) {
          send({ type: 'checkingPublication' })
          const refreshed = await runRemotePython('dev', 'publish-public-project.py', ['refresh', name], {
            timeout: 40, passSudoPassword: true,
          }).catch(() => null)
          if (refreshed?.code === 0) {
            send(rebuiltPublicSite)
          } else {
            const error = refreshed?.code === 3
              ? 'Контейнер пересоздан. Для обновления страницы нужен обычный index.html размером до 64 КиБ.'
              : refreshed?.code === 8
                ? 'Контейнер пересоздан. Выполняется другая публикация. Повторите операцию через несколько секунд.'
                : 'Контейнер пересоздан. Не удалось обновить страницу из index.html.'
            send({ ...rebuiltPublicSite, outcome: 'failed', error })
            completed = { ...completed, done: completed.done - 1, failed: completed.failed + 1 }
          }
        }
        if (environment === 'dev' && action !== 'stop' && publicationContainerStarted) {
          const error = await syncPublication(name, () => send({ type: 'checkingPublication' }))
          if (error) {
            send({ type: 'error', error })
            return
          }
        }
        send(completed)
      }).catch(() => {
        if (completed) send({ type: 'error', error: 'Не удалось подтвердить адрес сайта после запуска.' })
      }).finally(() => {
        clearInterval(heartbeat)
        invalidateInventory()
        if (!open) return
        if (!terminal) send({ type: 'error', error: 'Связь с сервером прервалась. Проверьте состояния контейнеров и повторите действие при необходимости.' })
        controller.close()
      })
    },
    cancel() {
      open = false
    },
  })

  return new Response(stream, { headers: {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'private, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  } })
}
