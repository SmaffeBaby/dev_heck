import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import type { ProjectLoadSample } from '../../types/shared/machineHistory'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { backendJson } from '../backend/client.server'

export const getProjectHistory = createServerFn({ method: 'GET' })
  .validator((input: { environment: Environment; project: string }) => {
    if (!input || !((input.environment === 'dev' && isProjectName(input.project))
      || (input.environment === 'crm' && input.project === 'magnat'))) {
      throw new Error('Проект не найден.')
    }
    return input
  })
  .handler(async ({ data }) => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    return backendJson<ProjectLoadSample[]>(`/internal/projects/${data.environment}/${encodeURIComponent(data.project)}/history`)
  })
