import { queryOptions } from '@tanstack/react-query'
import { redirect } from '@tanstack/react-router'
import { getDeploymentAccess } from '../services/projects/deploymentAccess'
import { getProjectGit } from '../services/projects/projectGit'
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
