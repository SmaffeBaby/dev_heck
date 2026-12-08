import { queryOptions } from '@tanstack/react-query'
import { getDashboard, getDashboardProjectMetadata, getDashboardStorage } from '../services/inventory/dashboard'
import { getMachineHistory } from '../services/inventory/machineHistory'
import { machineSampleInterval } from '../types/shared/machineHistory'

export const dashboardQuery = queryOptions({
  queryKey: ['dashboard'],
  queryFn: ({ signal }) => getDashboard({ signal }),
  staleTime: 20_000,
  refetchInterval: query => query.state.data?.updating ? 3000 : false,
  gcTime: 10 * 60_000,
})

export const dashboardStorageQuery = queryOptions({
  queryKey: ['dashboard-storage'],
  queryFn: ({ signal }) => getDashboardStorage({ signal }),
  staleTime: 60_000,
})

export const dashboardProjectMetadataQuery = queryOptions({
  queryKey: ['dashboard-project-metadata'],
  queryFn: ({ signal }) => getDashboardProjectMetadata({ signal }),
  staleTime: 60_000,
})

export const machineHistoryQuery = queryOptions({
  queryKey: ['machine-history'],
  queryFn: ({ signal }) => getMachineHistory({ signal }),
  staleTime: machineSampleInterval / 2,
  refetchInterval: machineSampleInterval / 2,
})
