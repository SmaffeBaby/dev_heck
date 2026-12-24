import { cpuDetails, cpuUsage } from '../../utils/shared/cpu'
import type { Host } from '../../types/shared/inventory'
import { defineChart, lineY } from '@tanstack/charts'
import { Chart } from '@tanstack/charts/react'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import { scaleUtc } from '@tanstack/charts/scales/time'
import { tooltip } from '@tanstack/charts/tooltip'
import { Cpu, MemoryStick } from 'lucide-react'
import { useId, useMemo, useState, type ReactNode } from 'react'
import { machineSampleInterval } from '../../types/shared/machineHistory'
import { bytes } from '../../utils/shared/formatBytes'
import { magnitude } from '../../utils/shared/formatNumbers'

const hour = 60 * 60_000
const ranges = [{ label: '1 ч', hours: 1 }, { label: '6 ч', hours: 6 }, { label: '24 ч', hours: 24 }]
const timeLabel = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit' })
const tooltipDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short' })
const metrics = [
  { key: 'ram', title: 'Оперативная память', icon: MemoryStick },
  { key: 'cpuPercent', title: 'Загрузка CPU', icon: Cpu },
] as const

interface Sample { id: string; time: number; cpuPercent: number | null; ram: number | null }
interface Series { id: string; label: string; color: string; cpuInfo?: Host['cpuInfo'] }
interface Props {
  samples: Sample[]
  series: Series[]
  updatedAt: number
  isError: boolean
  ramUnit: 'percent' | 'bytes'
  ramTotalBytes?: number
  cpuInfo?: Host['cpuInfo']
  description?: string
  controls?: ReactNode
  selection?: ReactNode
  emptyMessage?: string
}

export function LoadHistoryCharts({ samples, series, updatedAt, isError, ramUnit, ramTotalBytes, cpuInfo,
  description = 'Замеры раз в минуту · МСК', controls, selection, emptyMessage = 'За выбранный период пока нет замеров.' }: Props) {
  const [hours, setHours] = useState(1)
  const titleId = useId()
  const latestCpu = useMemo(() => {
    const latest = new Map<string, Sample>()
    for (const sample of samples) {
      if (sample.time > (latest.get(sample.id)?.time ?? 0)) latest.set(sample.id, sample)
    }
    return latest
  }, [samples])
  const charts = useMemo(() => {
    const cutoff = updatedAt - hours * hour
    const readings = samples.filter(sample => sample.time >= cutoff).sort((a, b) => a.time - b.time)
    return metrics.map(metric => {
      const visibleSeries = series.map(line => ({
        ...line,
        points: readings.flatMap(sample => {
          const value = sample[metric.key]
          return sample.id === line.id && value !== null ? [{ time: new Date(sample.time), value, cores: (line.cpuInfo ?? cpuInfo)?.cores }] : []
        }),
      })).filter(line => line.points.length > 0)
      const earliest = Math.min(...visibleSeries.map(line => line.points[0].time.getTime()), updatedAt - 4 * machineSampleInterval)
      const showBytes = metric.key === 'ram' && ramUnit === 'bytes'
      const format = (value: number) => showBytes ? bytes(value) : `${magnitude.format(value)}%`
      const capacity = showBytes && ramTotalBytes !== undefined && ramTotalBytes > 0 ? ramTotalBytes : undefined
      const peak = showBytes && capacity === undefined
        ? Math.max(...visibleSeries.flatMap(line => line.points.map(point => point.value)), 1024 ** 2)
        : 100
      const max = capacity ?? (showBytes
        ? 2 ** Math.ceil(Math.log2(peak))
        : 100)
      return {
        ...metric,
        capacity,
        hasData: visibleSeries.length > 0,
        definition: defineChart({
          clip: capacity !== undefined,
          marks: visibleSeries.map(line => lineY(line.points, {
            id: line.id,
            z: () => line.label,
            x: 'time',
            y: 'value',
            stroke: line.color,
            strokeWidth: 2,
            points: line.points.length <= 60,
          })),
          scales: {
            x: {
              scale: scaleUtc().domain([new Date(earliest), new Date(updatedAt)]),
              axis: { ticks: { count: 4, format: value => timeLabel.format(value) } },
            },
            y: {
              scale: scaleLinear().domain([0, max]),
              grid: true,
              axis: {
                ticks: {
                  values: [0, max / 4, max / 2, max * .75, max],
                  format: value => value === capacity ? `${format(value)} всего` : format(value),
                },
              },
            },
          },
          focus: 'group-x',
          tooltip: {
            use: tooltip,
            items: [
              { channel: 'x', label: 'Дата и время', text: point => tooltipDate.format(point.datum.time) },
              { channel: 'y', label: 'Использование', text: ({ datum }) => {
                if (metric.key !== 'cpuPercent' || !datum.cores) return format(datum.value)
                return format(datum.value) + ' · ' + cpuUsage(datum.cores, datum.value)
              } },
            ],
          },
        }),
      }
    })
  }, [samples, series, updatedAt, hours, ramUnit, ramTotalBytes, cpuInfo])

  return (
    <section className="machine-history" aria-labelledby={titleId}>
      <div className="machine-history-toolbar">
        <div>
          <h3 id={titleId}>История нагрузки</h3>
          <p>{description}</p>
        </div>
        <div className="machine-history-controls">
          {controls}
          <div className="machine-history-range" aria-label="Период графиков" role="group">
            {ranges.map(range => (
              <button type="button" key={range.hours} aria-pressed={hours === range.hours} onClick={() => setHours(range.hours)}>
                {range.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      {selection}
      {isError && <p className="dash-alert" role="status">Не удалось обновить историю нагрузки.</p>}
      <div className="machine-grid">
        {charts.map(({ key, title, icon: Icon, capacity, hasData, definition }) => (
          <div className="machine-card machine-chart" key={key}>
            <h4><Icon size={16} aria-hidden="true" /> {title}</h4>
            <ul aria-label="Ряды данных" className="machine-chart-legend">
              {series.map(item => <li key={item.id}><span style={{ backgroundColor: item.color }} />{item.label}
                {key === 'cpuPercent' && (item.cpuInfo ?? cpuInfo)?.cores && (
                  <small className="cpu-details">{cpuDetails(item.cpuInfo ?? cpuInfo, latestCpu.get(item.id)?.cpuPercent ?? null)}</small>
                )}</li>)}
            </ul>
            {hasData
              ? <Chart height={220} definition={definition} ariaLabel={title} />
              : <p className="machine-chart-empty" role="status">
                {emptyMessage}
                {capacity !== undefined && <span>Всего на ВМ {bytes(capacity)}</span>}
              </p>}
          </div>
        ))}
      </div>
    </section>
  )
}
