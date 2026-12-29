import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../shared/GlassSelect'
import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { projectHistoryQuery } from '../../queries/project'
import type { Environment, Host, Service } from '../../types/shared/inventory'
import type { ContainerLoadSample } from '../../types/shared/machineHistory'
import { MachineHistoryLoading } from '../Dashboard/DashboardLoading'
import { LoadHistoryCharts } from '../shared/LoadHistoryCharts'

interface Props {
  environment: Environment
  project: string
  ramTotalBytes?: number
  cpuInfo?: Host['cpuInfo']
  services: Service[]
}

const colors = ['#3466ca', '#277f75', '#a65383', '#c17429', '#7055ba', '#2581a7',
  '#bd5260', '#697b30', '#52619a', '#8e643a', '#427b53', '#a84eab']

type Scope = 'all' | 'other' | 'supabase' | 'selected'

function sumMetric(containers: ContainerLoadSample[], key: 'cpuPercent' | 'ramBytes') {
  const values = containers.map(container => container[key])
  if (values.some(value => value === null)) return null
  const total = values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  return key === 'cpuPercent' ? Math.min(100, total) : total
}

export default function ProjectHistoryCharts({ environment, project, ramTotalBytes, cpuInfo, services }: Props) {
  const { data, dataUpdatedAt, isPending, isError } = useQuery(projectHistoryQuery(environment, project))
  const [scope, setScope] = useState<Scope>('all')
  const [selected, setSelected] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const options = useMemo(() => {
    const containers = new Map<string, boolean | undefined>(services.map(service => [service.name, undefined]))
    for (const sample of data ?? []) {
      for (const [name, reading] of Object.entries(sample.containers ?? {})) {
        containers.set(name, reading.supabase)
      }
    }
    return [...containers.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [data, services])
  const selectedNames = useMemo(() => options.map(([name]) => name).filter(name => selected.includes(name)), [options, selected])
  const samples = useMemo(() => {
    if (scope === 'selected') {
      return (data ?? []).flatMap(sample => selectedNames.map(name => {
        const reading = sample.containers?.[name]
        return { id: name, time: sample.time, cpuPercent: reading?.cpuPercent ?? null, ram: reading?.ramBytes ?? null }
      }))
    }
    return (data ?? []).map(sample => {
      if (scope === 'all') return { id: project, time: sample.time, cpuPercent: sample.cpuPercent, ram: sample.ramBytes }
      const containers = sample.containers && Object.values(sample.containers).filter(container =>
        scope === 'supabase' ? container.supabase : !container.supabase)
      return { id: project, time: sample.time, cpuPercent: containers ? sumMetric(containers, 'cpuPercent') : null,
        ram: containers ? sumMetric(containers, 'ramBytes') : null }
    })
  }, [data, project, scope, selectedNames])
  const series = useMemo(() => scope === 'selected'
    ? options.flatMap(([name], index) => selected.includes(name) ? [{ id: name, label: name, color: colors[index % colors.length] }] : [])
    : [{ id: project, label: scope === 'all' ? project : scope === 'supabase' ? 'Supabase' : 'Без Supabase', color: colors[0] }],
  [options, selected, project, scope])

  if (isPending) return <MachineHistoryLoading />
  return (
    <LoadHistoryCharts samples={samples} series={series} updatedAt={dataUpdatedAt} isError={isError}
      ramUnit="bytes" ramTotalBytes={ramTotalBytes} cpuInfo={cpuInfo}
      emptyMessage={scope === 'selected' && !selectedNames.length ? 'Выберите контейнеры для сравнения.' : scope === 'all' ? undefined : 'Детализация контейнеров появится после новых замеров.'}
      controls={
        <GlassSelect label="Контейнеры для графиков" value={scope}
          options={[
            { value: 'all', label: 'Все контейнеры' },
            { value: 'other', label: 'Без Supabase' },
            { value: 'supabase', label: 'Только Supabase' },
            { value: 'selected', label: 'Выбранные контейнеры' },
          ]}
          onChange={value => setScope(value as Scope)} />
      }
      selection={scope === 'selected' && (
        <div className="machine-container-picker">
          <div className="machine-container-picker-header">
            <label>
              <span>Выбранные контейнеры ({selectedNames.length})</span>
              <GlassInput className="app-field w-full" clearable={false} aria-label="Поиск контейнеров" type="search" placeholder="Поиск контейнеров" value={search}
                onValueChange={setSearch} />
            </label>
            <button type="button" onClick={() => setSelected([])} disabled={!selected.length}>Сбросить</button>
          </div>
          <div className="machine-container-options">
            {options.filter(([name]) => name.toLowerCase().includes(search.trim().toLowerCase())).map(([name, supabase]) => (
              <label key={name}>
                <input type="checkbox" checked={selected.includes(name)}
                  onChange={event => setSelected(previous => event.target.checked ? [...previous, name] : previous.filter(item => item !== name))} />
                <span title={name}>{name}</span>{supabase && <small>Supabase</small>}
              </label>
            ))}
            {!options.length && <p className="dash-muted">Контейнеры пока недоступны.</p>}
          </div>
        </div>
      )} />
  )
}
