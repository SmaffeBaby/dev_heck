import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { machineHistoryQuery } from '../../queries/dashboard'
import type { Environment, Host } from '../../types/shared/inventory'
import { LoadHistoryCharts } from '../shared/LoadHistoryCharts'
import { MachineHistoryLoading } from './DashboardLoading'

const colors: Record<Environment, string> = { dev: '#3466ca', crm: '#277f75' }

export default function MachineHistoryCharts({ hosts }: { hosts: Host[] }) {
  const { data, dataUpdatedAt, isPending, isError } = useQuery(machineHistoryQuery)
  const samples = useMemo(() => (data ?? []).map(({ id, time, cpuPercent, ramPercent }) => ({
    id, time, cpuPercent, ram: ramPercent,
  })), [data])
  const series = useMemo(() => hosts.map(host => ({ id: host.id, label: host.hostname, color: colors[host.id] })), [hosts])

  if (isPending) return <MachineHistoryLoading />
  return <LoadHistoryCharts samples={samples} series={series} updatedAt={dataUpdatedAt} isError={isError} ramUnit="percent" />
}
