import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'

export const getProjectContainerDisk = createServerFn({ method: 'GET' })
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
        [data.environment, data.project, 'disk-size'], { timeout: 45, passSudoPassword: true })
      if (code === 0) {
        const bytes: unknown = JSON.parse(output)
        if (typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes >= 0) return bytes
      }
    } catch {
      // The directory size remains available independently of Docker.
    }
    throw new Error('Не удалось измерить размер контейнеров.')
  })
