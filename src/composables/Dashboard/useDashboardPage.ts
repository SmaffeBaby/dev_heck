import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { dashboardQuery } from '../../queries/dashboard'
import { useState } from 'react'
import { compareProjects, matches, totalDisk, type Selection, type Sort } from '../../utils/Dashboard/projectList'

const dashboardRoute = getRouteApi('/')

export function useDashboardPage() {
  const { data: { inventory, user }, refetch } = useSuspenseQuery(dashboardQuery)
  const { removed } = dashboardRoute.useSearch()
  const [selection, setSelection] = useState<Selection>('all')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('name')
  const [refreshing, setRefreshing] = useState(false)
  const [failedRefresh, setFailedRefresh] = useState(false)
  const active = inventory.hosts.filter(host => selection === 'all' || host.id === selection)
  const certificates = inventory.certificates.filter(endpoint => selection === 'all' || endpoint.environment === selection)
  const capacity = totalDisk(active.flatMap(host => host.disks))
  const hasDiskData = capacity.totalBytes > 0
  const online = active.filter(host => host.available).length
  const count = active.reduce((sum, host) => sum + host.projects.length, 0)
  const normalizedQuery = query.trim().toLowerCase()
  const groups = active.map(host => ({
    host,
    projects: host.projects.filter(project => !normalizedQuery || matches(project, normalizedQuery))
      .sort((a, b) => compareProjects(a, b, sort)),
  }))
  const visibleCount = groups.reduce((sum, group) => sum + group.projects.length, 0)

  async function refresh() {
    setRefreshing(true)
    setFailedRefresh(false)
    try {
      await refetch({ throwOnError: true })
    } catch {
      setFailedRefresh(true)
    } finally {
      setRefreshing(false)
    }
  }

  return {
    inventory, email: user.email, removed, selection, setSelection, query, setQuery, sort, setSort,
    refreshing, failedRefresh, active, certificates, capacity, hasDiskData, online, count,
    groups, visibleCount, refresh,
  }
}
