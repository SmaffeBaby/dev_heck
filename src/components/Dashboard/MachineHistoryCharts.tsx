import { useQuery } from '@tanstack/react-query'
import { defineChart, lineY } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { scaleUtc } from '@tanstack/charts/scales/time'
import { tooltip } from '@tanstack/charts/tooltip'
import { Cpu, MemoryStick } from 'lucide-react'
import { useMemo, useState } from 'react'
import { machineHistoryQuery } from '../../queries/dashboard'
import type { Environment, Host } from '../../types/shared/inventory'
import { machineSampleInterval } from '../../types/shared/machineHistory'
import { magnitude } from '../../utils/shared/formatNumbers'
import { MachineHistoryLoading } from './DashboardLoading'

const hour = 60 * 60_000
const ranges = [{ label: '1 ч', hours: 1 }, { label: '6 ч', hours: 6 }, { label: '24 ч', hours: 24 }]
const timeLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' })
const tooltipDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short' })
const colors: Record<Environment, string> = { dev: '#3466ca', crm: '#277f75' }
const metrics = [
  { key: 'ramPercent', title: 'Оперативная память', icon: MemoryStick },
  { key: 'cpuPercent', title: 'Загрузка CPU', icon: Cpu },
] as const

export default function MachineHistoryCharts({ hosts }: { hosts: Host[] }) {
  const { data, dataUpdatedAt, isPending, isError } = useQuery(machineHistoryQuery)
  const [hours, setHours] = useState(1)

  const charts = useMemo(() => {
    const cutoff = dataUpdatedAt - hours * hour
    const readings = (data ?? []).filter(sample => sample.time >= cutoff)
    return metrics.map(metric => {
      const visibleHosts = hosts.map(host => {
        const points: { time: Date; value: number }[] = []
        for (const sample of readings) {
          const value = sample[metric.key]
          if (sample.id === host.id && value !== null) {
            points.push({ time: new Date(sample.time), value })
          }
        }
        return { host, points }
      }).filter(({ points }) => points.length > 0)
      const earliest = Math.min(
        ...visibleHosts.map(({ points }) => points[0].time.getTime()),
        dataUpdatedAt - 4 * machineSampleInterval,
      )
      return {
        ...metric,
        hasData: visibleHosts.length > 0,
        definition: defineChart({
          marks: visibleHosts.map(({ host, points }) =>
            lineY(points, {
              id: host.id,
              z: () => host.hostname,
              x: 'time',
              y: 'value',
              stroke: colors[host.id],
              strokeWidth: 2,
              points: points.length <= 60,
            })),
          scales: {
            x: {
              scale: scaleUtc().domain([new Date(earliest), new Date(dataUpdatedAt)]),
              axis: { ticks: { count: 4, format: value => timeLabel.format(value) } },
            },
            y: {
              scale: scaleLinear().domain([0, 100]),
              grid: true,
              axis: { ticks: { values: [0, 25, 50, 75, 100], format: value => `${value}%` } },
            },
          },
          focus: 'group-x',
          tooltip: {
            use: tooltip,
            items: [
              { channel: 'x', label: 'Дата и время', text: point => tooltipDate.format(point.datum.time) },
              { channel: 'y', label: 'Использование', text: point => `${magnitude.format(point.datum.value)}%` },
            ],
          },
        }),
      }
    })
  }, [data, dataUpdatedAt, hosts, hours])

  if (isPending) return <MachineHistoryLoading />

  return (
    <section className="machine-history" aria-labelledby="machine-history-title">
      <div className="machine-history-toolbar">
        <div>
          <h3 id="machine-history-title">История нагрузки</h3>
          <p>Замеры раз в минуту · МСК</p>
        </div>
        <div className="machine-history-range" aria-label="Период графиков" role="group">
          {ranges.map(range => (
            <button type="button" key={range.hours} aria-pressed={hours === range.hours} onClick={() => setHours(range.hours)}>
              {range.label}
            </button>
          ))}
        </div>
      </div>
      {isError && <p className="dash-alert" role="status">Не удалось обновить историю нагрузки.</p>}
      <div className="machine-grid">
        {charts.map(({ key, title, icon: Icon, hasData, definition }) => (
          <div className="machine-card machine-chart" key={key}>
            <h4><Icon size={16} aria-hidden="true" /> {title}</h4>
            <ul aria-label="Виртуальные машины" className="machine-chart-legend">
              {hosts.map(host => <li key={host.id}><span style={{ backgroundColor: colors[host.id] }} />{host.hostname}</li>)}
            </ul>
            {hasData
              ? <Chart height={220} definition={definition} ariaLabel={title} />
              : <p className="machine-chart-empty" role="status">За выбранный период пока нет замеров.</p>}
          </div>
        ))}
      </div>
    </section>
  )
}
