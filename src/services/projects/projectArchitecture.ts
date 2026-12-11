import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import type { ProjectArchitecture } from '../../types/shared/projectArchitecture'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'

export const getProjectArchitecture = createServerFn({ method: 'GET' })
  .validator((input: { environment: Environment; project: string }) => {
    if (!input || !((input.environment === 'dev' && isProjectName(input.project))
      || (input.environment === 'crm' && input.project === 'magnat'))) {
      throw new Error('Схема недоступна для этого проекта.')
    }
    return input
  })
  .handler(async ({ data }) => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    try {
      const { code, output } = await runRemotePython(data.environment, 'project-files.py',
        [data.environment, data.project, 'architecture', ''], { timeout: 10, passSudoPassword: data.environment === 'crm' })
      if (code === 0) return JSON.parse(output) as ProjectArchitecture
    } catch {
      // The overview can still show the rest of the project information.
    }
    throw new Error('Не удалось построить схему проекта.')
  })
