import { getRouteApi } from '@tanstack/react-router'

const projectRoute = getRouteApi('/projects/$environment/$projectName')

export function useProjectPage() {
  const { email, host, project } = projectRoute.useLoaderData()
  const { projectName } = projectRoute.useParams()
  const { tab, section, deleteError } = projectRoute.useSearch()
  return { email, host, project, projectName, tab: tab ?? 'overview', section, deleteError }
}
