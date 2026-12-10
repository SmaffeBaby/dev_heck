import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { Environment } from '../../types/shared/inventory'
import type { WebsiteMetricsResult } from '../../types/shared/projectWebsiteMetrics'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { readInventory } from '../inventory/inventory.server'
import { measureWebsite } from './projectWebsiteMetrics.server'

export const getProjectWebsiteMetrics = createServerFn({ method: 'POST' })
  .validator((input: { environment: Environment; project: string }) => {
    if (!input || !((input.environment === 'dev' && isProjectName(input.project))
      || (input.environment === 'crm' && input.project === 'magnat'))) {
      throw new Error('Проект недоступен.')
    }
    return input
  })
  .handler(async ({ data }): Promise<WebsiteMetricsResult> => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    const inventory = await readInventory(true)
    const project = inventory.hosts.find(host => host.id === data.environment)?.projects.find(project => project.name === data.project)
    const site = project && projectWebsite(data.environment, project, inventory.certificates)
    const url = site?.label === 'Сайт' ? URL.parse(site.url) : null
    if (url?.protocol !== 'https:' || url.username || url.password) return { error: 'no-site' }
    return measureWebsite(url)
  })
