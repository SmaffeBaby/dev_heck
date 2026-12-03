import { Box, FolderOpen, HardDrive, MemoryStick } from 'lucide-react'
import type { Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

export function ProjectOverview({ project }: { project: Project }) {
  return (
    <>
      <section className="summary-grid" aria-label="Ресурсы проекта">
        <div className="summary-card">
          <div className="summary-label"><HardDrive size={18} /> Размер каталога</div>
          <div className="summary-number">{project.diskPartial ? '≥ ' : ''}{bytes(project.diskBytes)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label"><MemoryStick size={18} /> RAM контейнеров</div>
          <div className="summary-number">{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label"><Box size={18} /> Запущенные контейнеры</div>
          <div className="summary-number">{project.memoryBytes === null && !project.services.length ? '—' : project.services.length}</div>
        </div>
      </section>
      <section className="project-info-card dash-section">
        <h2><FolderOpen size={18} /> Компоненты проекта</h2>
        {project.components.length ? (
          <ul className="project-info-list">
            {project.components.map(component => (
              <li key={component.path}>
                <div><strong>{component.name}</strong><code>{component.path}</code></div>
                <span>{bytes(component.diskBytes)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="dash-muted">Отдельные манифесты компонентов не найдены.</p>}
      </section>
    </>
  )
}
