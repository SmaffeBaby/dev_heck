import { Box } from 'lucide-react'
import type { Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

export function ProjectContainers({ project }: { project: Project }) {
  return (
    <section className="project-info-card">
      <h2><Box size={18} /> Контейнеры</h2>
      {project.services.length ? (
        <ul className="project-info-list">
          {project.services.map(service => (
            <li key={service.name}>
              <div><strong>{service.name}</strong><code>{service.image}</code></div>
              <span>{bytes(service.memoryBytes)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="dash-muted">{project.memoryBytes === null ? 'Метрики контейнеров недоступны.' : 'Запущенные контейнеры не найдены.'}</p>}
    </section>
  )
}
