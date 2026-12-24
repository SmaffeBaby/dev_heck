import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { machineHistoryQuery } from '../../queries/dashboard'
import type { Environment, Host } from '../../types/shared/inventory'
import type { ContainerLoadGroup } from '../../types/shared/machineHistory'
import { LoadHistoryCharts } from '../shared/LoadHistoryCharts'
import { MachineHistoryLoading } from './DashboardLoading'

const colors: Record<Environment, string> = { dev: '#3466ca', crm: '#277f75' }

export default function MachineHistoryCharts({ hosts }: { hosts: Host[] }) {
  const { data, dataUpdatedAt, isPending, isError } = useQuery(machineHistoryQuery)
  const [scope, setScope] = useState<'machine' | ContainerLoadGroup>('machine')
  const samples = useMemo(() => (data ?? []).map(sample => {
    const reading = scope === 'machine' ? sample : sample.containerLoad?.[scope]
    return { id: sample.id, time: sample.time, cpuPercent: reading?.cpuPercent ?? null, ram: reading?.ramPercent ?? null }
  }), [data, scope])
  const series = useMemo(() => hosts.map(host => ({ id: host.id, label: host.hostname, cpuInfo: host.cpuInfo, color: colors[host.id] })), [hosts])

  if (isPending) return <MachineHistoryLoading />
  return <LoadHistoryCharts samples={samples} series={series} updatedAt={dataUpdatedAt} isError={isError} ramUnit="percent"
    description={scope === 'machine' ? undefined : 'Контейнеры проектов · CPU и RAM в % от ресурсов ВМ · Замеры раз в минуту, МСК'}
    emptyMessage={scope === 'machine' ? undefined : 'Детализация контейнеров появится после новых замеров.'}
    controls={
      <select className="machine-history-select" aria-label="Источник нагрузки" value={scope}
        onChange={event => setScope(event.target.value as typeof scope)}>
        <option value="machine">Вся ВМ</option>
        <option value="all">Все контейнеры проектов</option>
        <option value="other">Контейнеры без Supabase</option>
        <option value="supabase">Только Supabase</option>
      </select>
    } />
}
