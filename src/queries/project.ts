import { queryOptions } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { getDeploymentAccess } from '../services/projects/deploymentAccess'
import { getProjectArchitecture } from '../services/projects/projectArchitecture'
import { getProjectHistory } from '../services/projects/projectHistory'
import { getProjectGit } from '../services/projects/projectGit'
import { getProjectReleases } from '../services/projects/projectReleases'
import { getProjectWebsiteMetrics } from '../services/projects/projectWebsiteMetrics'
import type { Environment } from '../types/shared/inventory'
import { machineSampleInterval } from '../types/shared/machineHistory'
import type { GitBranchSelection } from '../types/shared/projectGit'
import type { ProjectContainer } from '../types/shared/containerActions'

export const deploymentAccessQuery = queryOptions({
  queryKey: ['deployment-access'],
  queryFn: ({ signal }) => getDeploymentAccess({ signal }),
  staleTime: 10 * 60_000,
  gcTime: 30 * 60_000,
})

export const projectContainersQuery = (endpoint: string) => queryOptions({
  queryKey: ['project-containers', endpoint],
  queryFn: async ({ signal }): Promise<ProjectContainer[]> => {
    const response = await fetch(endpoint, { signal })
    if (response.status === 401) throw redirect({ to: '/login', reloadDocument: true })
    if (!response.ok) throw new Error(await response.text())
    return response.json()
  },
  staleTime: 15_000,
})

export const projectGitQuery = (environment: string, project: string, selection?: GitBranchSelection) => queryOptions({
  queryKey: ['project-git', environment, project, selection],
  queryFn: ({ signal }) => getProjectGit({ data: { environment, project, selection }, signal }),
  staleTime: 5 * 60_000,
})

export const projectArchitectureQuery = (environment: Environment, project: string, path: string) => queryOptions({
  queryKey: ['project-architecture', environment, project, path],
  queryFn: ({ signal }) => getProjectArchitecture({ data: { environment, project }, signal }),
  staleTime: 60_000,
  retry: false,
})

export const projectReleasesQuery = (environment: Environment, project: string) => queryOptions({
  queryKey: ['project-releases', environment, project],
  queryFn: ({ signal }) => getProjectReleases({ data: { environment, project }, signal }),
  staleTime: 60_000,
  retry: false,
})

export const projectWebsiteMetricsQuery = (environment: Environment, project: string, url?: string) => queryOptions({
  queryKey: ['project-website-browser-metrics', environment, project, url],
  queryFn: ({ signal }) => getProjectWebsiteMetrics({ data: { environment, project }, signal }),
  enabled: false,
  retry: false,
  gcTime: 15 * 60_000,
})

export const projectHistoryQuery = (environment: Environment, project: string) => queryOptions({
  queryKey: ['project-history', environment, project],
  queryFn: ({ signal }) => getProjectHistory({ data: { environment, project }, signal }),
  staleTime: machineSampleInterval / 2,
  refetchInterval: machineSampleInterval / 2,
})
