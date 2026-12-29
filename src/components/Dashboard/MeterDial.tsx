import { magnitude } from '../../utils/shared/formatNumbers'

const ticks = 48

interface Segment {
  size: number
  color: string
}

function share(size: number, capacity: number) {
  if (!capacity) return '—'
  const value = size / capacity * 100
  return value > 0 && value < 0.1 ? '<0,1%' : `${magnitude.format(value)}%`
}

interface MeterDialProps {
  hideTotal?: boolean
  used: number | null
  total: number
  color?: string
  items?: Segment[]
  selected?: Segment
}

export function MeterDial({ used, total, color, items, selected, hideTotal }: MeterDialProps) {
  const size = used ?? 0
  const parts = items ?? [{ size, color }]
  const measured = parts.reduce((sum, item) => sum + item.size, 0)
  // A file scan can count more bytes than the filesystem reports as used.
  const scale = total ? ticks / total * size / Math.max(measured, size, 1) : 0
  let end = 0
  const segments = parts.map(item => {
    const start = end
    end += item.size * scale
    return { item, start, end }
  })
  const selectedSegment = segments.find(segment => segment.item === selected)
  // Give a tiny category a visible tick on selection if it falls between two marks.
  const highlight = selectedSegment && selectedSegment.end > selectedSegment.start
    ? Math.floor((selectedSegment.start + selectedSegment.end) / 2) : -1

  return (
    <span className="meter-dial">
      <svg viewBox="0 0 80 80" aria-hidden="true">
        {Array.from({ length: ticks }, (_, i) => {
          const position = i === 0 && end < 0.5 ? 0 : i + 0.5
          const owner = segments.find(segment => segment.end > position)?.item
          const active = selected && (owner === selected || i === highlight)
          return <line key={i} transform={`rotate(${i * 360 / ticks} 40 40)`}
            x1="40" y1="3" x2="40" y2={active ? 15 : 12}
            stroke={(active ? selected : owner)?.color ?? 'var(--meter-track)'} strokeWidth="2.9" strokeLinecap="round"
            opacity={selected && !active ? 0.25 : 1} />
        })}
      </svg>
      {(!hideTotal || selected) && <strong>{used === null ? '—' : share(selected?.size ?? used, total)}</strong>}
    </span>
  )
}
