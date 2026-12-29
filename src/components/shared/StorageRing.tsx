import type { ReactNode } from 'react'

export const storageColors = ['#3366c8', '#218477', '#8457bd', '#de8835', '#bd5079', '#2695b9', '#7b8fae']
export const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })

export function StorageRing({ parts, total, children }: {
  parts: { size: number }[]
  total: number
  children: ReactNode
}) {
  let offset = 0
  const stops = parts.map(({ size }, index) => {
    const start = offset
    offset += size / total * 100
    return `${storageColors[index % storageColors.length]} ${start}% ${offset}%`
  })
  return (
    <div className="storage-ring" aria-hidden="true" style={{ background: `conic-gradient(${stops.join(', ')})` }}>
      <div>{children}</div>
    </div>
  )
}
