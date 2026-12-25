import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type { Environment } from '../../types/shared/inventory'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'
import { getCurrentUser } from '../auth/session'
import { backendJson } from '../backend/client.server'

interface Selection {
  environment: Environment
  ids: string[]
  confirmed: boolean
}

export type BackupResult = 'deleted' | 'busy' | 'protected' | 'changed' | 'failed' | 'unknown'

export const deleteBackups = createServerFn({ method: 'POST' })
  .validator((input: Selection) => {
    if (!input || input.confirmed !== true || !['dev', 'crm'].includes(input.environment)
      || !Array.isArray(input.ids) || !input.ids.length || input.ids.length > 200
      || input.ids.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
      || new Set(input.ids).size !== input.ids.length) {
      throw new Error('Проверьте выбранные копии и подтвердите удаление.')
    }
    return { environment: input.environment, ids: input.ids }
  })
  .handler(async ({ data }) => {
    if (!isSameOriginForm(getRequest())) throw new Error('Запрос отклонён. Обновите страницу.')
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    return backendJson<Record<string, BackupResult>>('/internal/storage/delete-backups', data, 105_000)
  })
