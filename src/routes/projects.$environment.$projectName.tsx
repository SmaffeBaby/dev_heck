import { createFileRoute, notFound } from '@tanstack/react-router'
import { ProjectNotFoundPage } from '../pages/ProjectNotFoundPage'
import { ProjectPage } from '../pages/ProjectPage'
import { dashboardQuery } from '../queries/dashboard'
import { deploymentAccessQuery } from '../queries/project'
import type { Inventory } from '../types/shared/inventory'
import { parseProjectSearch } from '../utils/Project/projectTabs'

export const Route = createFileRoute('/projects/$environment/$projectName')({
  validateSearch: parseProjectSearch,
  loaderDeps: ({ search }) => ({ prompts: search.tab === 'prompts' }),
  loader: async ({ context: { queryClient }, params, deps }) => {
    if (params.environment !== 'dev' && params.environment !== 'crm') throw notFound()
    const findHost = ({ inventory }: { inventory: Inventory }) =>
      inventory.hosts.find(host => host.id === params.environment)
    let host = findHost(await queryClient.ensureQueryData({ ...dashboardQuery, revalidateIfStale: true }))
    if (host && !host.projects.some(project => project.name === params.projectName)) {
      host = findHost(await queryClient.fetchQuery(dashboardQuery))
    }
    const project = host?.projects.find(project => project.name === params.projectName)
    if (!host || (host.available && !project)) throw notFound()
    if (deps.prompts && project) await queryClient.ensureQueryData({ ...deploymentAccessQuery, revalidateIfStale: true })
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: ({ params }) => ({ meta: [{ title: `${params.projectName} · dev_check` }] }),
  notFoundComponent: ProjectNotFoundPage,
  component: ProjectPage,
})
