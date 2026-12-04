import { getCurrentUser } from '../auth/session'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import type { CreateProjectError } from '../../utils/NewProject/createProjectErrors'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'

function formError(error: CreateProjectError, name?: string) {
  const query = new URLSearchParams({ error })
  if (name) query.set('name', name)
  return sessionRedirect(`/projects/new?${query}`)
}

export async function handleCreateProject(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  if (!await getCurrentUser()) return sessionRedirect('/login')

  const form = await request.formData().catch(() => null)
  const name = form?.get('name')
  const formName = typeof name === 'string' ? name.slice(0, 48) : undefined
  if (!isProjectName(name)) return formError('invalid', formName)

  try {
    const { code } = await runRemotePython('dev', 'publish-public-project.py', ['create', name], { timeout: 65, passSudoPassword: true })
    if (code === 3) return formError('exists', name)
    if (code === 5) return formError('addressTaken', name)
    if (code !== 0) return formError('unavailable', name)
    invalidateInventory()
    return sessionRedirect(`/projects/dev/${name}?tab=publish`)
  } catch {
    return formError('unavailable', name)
  }
}

export async function handleProjectPreview(name: string) {
  if (!await getCurrentUser()) return sessionRedirect('/login')
  if (!isProjectName(name)) return sessionError('Стартовая страница не найдена.', 404)

  try {
    const { code, output } = await runRemotePython('dev', 'dev-projects.py', ['preview', name], { timeout: 8 })
    if (code === 4) return sessionError('Стартовая страница не найдена.', 404)
    if (code !== 0) return sessionError('Превью временно недоступно.', 503)
    return new Response(output, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return sessionError('Превью временно недоступно.', 503)
  }
}
