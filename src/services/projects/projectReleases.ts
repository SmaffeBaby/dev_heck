import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import type { ProjectReleaseStorage } from '../../types/shared/projectReleases'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'

export const getProjectReleases = createServerFn({ method: 'GET' })
  .validator((input: { environment: Environment; project: string }) => {
    if (!input || !((input.environment === 'dev' && isProjectName(input.project))
      || (input.environment === 'crm' && input.project === 'magnat'))) {
      throw new Error('Проект не найден.')
    }
    return input
  })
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
