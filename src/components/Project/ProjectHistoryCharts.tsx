import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { projectHistoryQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import { MachineHistoryLoading } from '../Dashboard/DashboardLoading'
import { LoadHistoryCharts } from '../shared/LoadHistoryCharts'

interface Props {
  environment: Environment
  project: string
  ramTotalBytes?: number
}

export default function ProjectHistoryCharts({ environment, project, ramTotalBytes }: Props) {
  const { data, dataUpdatedAt, isPending, isError } = useQuery(projectHistoryQuery(environment, project))
  const samples = useMemo(() => (data ?? []).map(({ time, cpuPercent, ramBytes }) => ({
    id: project, time, cpuPercent, ram: ramBytes,
  })), [data, project])
  const series = useMemo(() => [{ id: project, label: project, color: '#3466ca' }], [project])

  if (isPending) return <MachineHistoryLoading />
  return (
    <LoadHistoryCharts samples={samples} series={series} updatedAt={dataUpdatedAt} isError={isError}
      ramUnit="bytes" ramTotalBytes={ramTotalBytes} description="Контейнеры проекта · CPU в процентах от мощности ВМ · Замеры раз в минуту, МСК" />
  )
}
