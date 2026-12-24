import { ChartPie } from 'lucide-react'
import { useState } from 'react'
import type { Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

const colors = ['#3366c8', '#218477', '#8457bd', '#de8835', '#bd5079', '#2695b9', '#7b8fae']
const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })

function diskUsage(project: Project) {
  const folders = (project.diskDirectories ?? []).map(folder => ({ name: folder.name + '/', size: folder.bytes }))
  const measured = folders.reduce((sum, item) => sum + item.size, 0)
  const remaining = (project.diskBytes ?? 0) - measured
  if (remaining > 0) folders.push({ name: folders.length ? 'Файлы в корне' : 'Каталог проекта', size: remaining })
  const images = (project.containerDiskImages ?? []).map(image => ({ name: 'Образ · ' + image.name, size: image.bytes }))
  const writable = (project.containerDiskBytes ?? 0) - images.reduce((sum, image) => sum + image.size, 0)
  if (writable > 0) images.push({ name: images.length ? 'Слои записи контейнеров' : 'Образы и слои Docker', size: writable })
  return [...folders, ...images]
}

export function ProjectStorageChart({ project }: { project: Project }) {
  const [ram, setRam] = useState(false)
  const entries = ram
    ? project.services.map(service => ({ name: service.name, size: service.memoryBytes ?? 0 }))
    : diskUsage(project)
  const ordered = entries.filter(entry => entry.size > 0).sort((a, b) => b.size - a.size)
  const total = ordered.reduce((sum, entry) => sum + entry.size, 0)
  const partial = ram ? project.memoryPartial || project.memoryBytes === null
    : project.diskPartial || project.diskBytes === null || project.containerDiskBytes == null
  const approximate = !ram && Boolean(project.containerDiskBytes)
  const parts = ordered.length <= colors.length ? ordered : [
    ...ordered.slice(0, colors.length - 1),
    { name: 'Остальное', size: ordered.slice(colors.length - 1).reduce((sum, item) => sum + item.size, 0) },
  ]
  let offset = 0
  const stops = parts.map(({ size }, index) => {
    const start = offset
    offset += size / total * 100
    return `${colors[index]} ${start}% ${offset}%`
  })
  return (
    <section className="project-info-card dash-section project-storage">
      <div className="project-storage-heading">
        <h2><ChartPie size={18} /> {ram ? 'Память контейнеров' : 'Место на диске'}</h2>
        <div className="machine-history-range" role="group" aria-label="Ресурс проекта">
          <button type="button" aria-pressed={!ram} onClick={() => setRam(false)}>Диск</button>
          <button type="button" aria-pressed={ram} onClick={() => setRam(true)}>RAM</button>
        </div>
      </div>
      {total > 0 ? (
        <div className="storage-breakdown">
          <div className="storage-ring" aria-hidden="true" style={{ background: `conic-gradient(${stops.join(', ')})` }}>
            <div><strong>{partial ? '≥ ' : approximate ? '≈ ' : ''}{bytes(total)}</strong>{ram ? 'RAM' : 'На диске'}</div>
          </div>
          <div>
            <ul aria-label="Распределение объёма">
              {parts.map(({ name, size }, index) => (
                <li key={index}>
                  <i style={{ background: colors[index] }} />
                  <span>{name}</span><strong>{bytes(size)}</strong>
                  <span>{size / total < 0.001 ? '< 0,1%' : percent.format(size / total)}</span>
                </li>
              ))}
            </ul>
            {ordered.length > colors.length && (
              <details className="storage-extra">
                <summary>Состав последней группы ({ordered.length - colors.length + 1})</summary>
                {ordered.slice(colors.length - 1).map(entry => (
                  <div key={entry.name}><span>{entry.name}</span><strong>{bytes(entry.size)}</strong></div>
                ))}
              </details>
            )}
            {partial && <p className="dash-muted">Доли рассчитаны по доступным замерам.</p>}
            {approximate && <p className="dash-muted">Общие слои разных образов могут учитываться несколько раз. Внешние тома и кэш сборки исключены.</p>}
          </div>
        </div>
      ) : <p className="dash-muted">{partial ? 'Нет данных о размере.' : 'Занято 0 Б.'}</p>}
    </section>
  )
}
