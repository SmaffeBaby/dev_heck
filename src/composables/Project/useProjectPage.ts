import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { dashboardQuery } from '../../queries/dashboard'
import { projectNavigation } from '../../utils/shared/projectNavigation'

const projectRoute = getRouteApi('/projects/$environment/$projectName')

export function useProjectPage() {
  const { data: { user, inventory } } = useSuspenseQuery(dashboardQuery)
  const { environment, projectName } = projectRoute.useParams()
  const host = inventory.hosts.find(host => host.id === environment)
  const project = host?.projects.find(project => project.name === projectName)
  const { tab, section, deleteError } = projectRoute.useSearch()
  return { email: user.email, host, project, projects: projectNavigation(inventory.hosts), projectName, tab: tab ?? 'overview', section, deleteError }
}
