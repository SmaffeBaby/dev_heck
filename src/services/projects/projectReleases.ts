import { getRequest } from '@tanstack/react-start/server'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'
import { invalidateInventory } from '../inventory/inventory.server'
import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import type { ProjectReleaseStorage } from '../../types/shared/projectReleases'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'

function validateProject(input: { environment: Environment; project: string }) {
  if (!input || !((input.environment === 'dev' && isProjectName(input.project))
    || (input.environment === 'crm' && input.project === 'magnat'))) {
    throw new Error('Проект не найден.')
  }
  return input
}

export const getProjectReleases = createServerFn({ method: 'GET' })
  .validator(validateProject)
  .handler(async ({ data }) => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    try {
      const { code, output } = await runRemotePython(data.environment, 'container-actions.py',
        [data.environment, data.project, 'release-storage'], { timeout: 55, passSudoPassword: true })
      if (code === 0) return JSON.parse(output) as ProjectReleaseStorage
    } catch {
      // Allow the user to retry loading this tab independently.
    }
    throw new Error('Не удалось получить релизы и кэши сборок.')
  })

export const deleteProjectRelease = createServerFn({ method: 'POST' })
  .validator((input: { environment: Environment; project: string; version: string }) => {
    validateProject(input)
    if (typeof input.version !== 'string' || !/^[a-f0-9]{40}$/.test(input.version)) {
      throw new Error('Некорректная версия релиза.')
    }
    return input
  })
  .handler(async ({ data }) => {
    if (!isSameOriginForm(getRequest())) return { error: 'Запрос отклонён. Обновите страницу.' }
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    const { code, output } = await runRemotePython(data.environment, 'container-actions.py',
      [data.environment, data.project, 'delete-release', data.version], { timeout: 75, passSudoPassword: true })
    const result = code === 0 ? JSON.parse(output) as { deleted?: boolean; error?: string } : null
    if (!result?.deleted) return { error: result?.error ?? 'Не удалось удалить релиз. Обновите список.' }
    await invalidateInventory()
    return { error: null }
  })
