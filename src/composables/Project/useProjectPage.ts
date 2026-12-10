import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { dashboardProjectMetadataQuery, dashboardQuery } from '../../queries/dashboard'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import { serverNavigation } from '../../utils/shared/serverNavigation'

const projectRoute = getRouteApi('/projects/$environment/$projectName')

export function useProjectPage() {
  const { data: { user, inventory } } = useSuspenseQuery(dashboardQuery)
  const { environment, projectName } = projectRoute.useParams()
  const host = inventory.hosts.find(host => host.id === environment)
  const project = host?.projects.find(project => project.name === projectName)
  const website = host && project && projectWebsite(host.id, project, inventory.certificates)
  const siteUrl = website?.label === 'Сайт' ? website.url : undefined
  const { data: websiteMetadata } = useQuery({ ...dashboardProjectMetadataQuery, enabled: Boolean(siteUrl) })
  const metadata = siteUrl ? websiteMetadata?.[siteUrl] : undefined
  const { tab, section, deleteError } = projectRoute.useSearch()
  return { email: user.email, host, project, metadata, siteUrl, servers: serverNavigation(inventory.hosts), projectName, tab: tab ?? 'overview', section, deleteError }
}
