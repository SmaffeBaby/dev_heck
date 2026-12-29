import { GlassSelect } from '../shared/GlassSelect'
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
    emptyMessage={scope === 'machine' ? undefined : 'Детализация контейнеров появится после новых замеров.'}
    controls={
      <GlassSelect label="Источник нагрузки" value={scope}
        options={[
          { value: 'machine', label: 'Вся ВМ' },
          { value: 'all', label: 'Все контейнеры проектов' },
          { value: 'other', label: 'Контейнеры без Supabase' },
          { value: 'supabase', label: 'Только Supabase' },
        ]}
        onChange={value => setScope(value as typeof scope)} />
    } />
}
