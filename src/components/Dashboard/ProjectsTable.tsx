import { Link } from '@tanstack/react-router'
import { ChevronRight, FolderOpen, Search } from 'lucide-react'
import type { Host, Project } from '../../types/shared/inventory'
import type { Sort } from '../../utils/Dashboard/projectList'
import { bytes } from '../../utils/shared/formatBytes'

interface Props {
  groups: { host: Host; projects: Project[] }[]
  visibleCount: number
  query: string
  onQueryChange: (value: string) => void
  sort: Sort
  onSortChange: (value: Sort) => void
}

export function ProjectsTable({ groups, visibleCount, query, onQueryChange, sort, onSortChange }: Props) {
  return (
    <section aria-labelledby="projects-title" className="dash-section projects-panel">
      <div className="project-toolbar">
        <div className="project-title"><h2 id="projects-title">Проекты</h2><span>{visibleCount}</span></div>
        <div className="project-controls">
          <label className="project-search"><Search size={16} /><input type="search" value={query} onChange={event => onQueryChange(event.target.value)} aria-label="Поиск по проекту или стеку" placeholder="Поиск по проекту или стеку" /></label>
          <select aria-label="Сортировка проектов" value={sort} onChange={event => onSortChange(event.target.value as Sort)}>
            <option value="name">По названию</option><option value="diskBytes">По размеру</option><option value="memoryBytes">По RAM</option>
          </select>
        </div>
      </div>
      <div className="project-table-wrap">
        <table className="project-table">
          <thead><tr><th scope="col">Проект</th><th scope="col" title="Место на диске, занятое каталогом проекта">Размер каталога</th><th scope="col" title="Суммарная RAM запущенных контейнеров проекта">RAM контейнеров</th></tr></thead>
          {groups.filter(group => group.projects.length > 0).map(({ host, projects }) => (
            <tbody key={host.id}>
              <tr className="project-group"><th scope="rowgroup" colSpan={3}><span><FolderOpen size={15} /> {host.label}</span></th></tr>
              {projects.map(project => (
                <tr key={project.path} className="project-row">
                  <th scope="row">
                    <Link to="/projects/$environment/$projectName" params={{ environment: host.id, projectName: project.name }} className="project-name">
                      <ChevronRight size={15} />
                      <span><strong>{project.name}</strong><small>{project.path}</small></span>
                    </Link>
                  </th>
                  <td className="numeric" title={project.diskPartial ? 'Часть каталога недоступна для измерения' : undefined}>{project.diskPartial ? '≥ ' : ''}{bytes(project.diskBytes)}</td>
                  <td><span className="numeric" title={project.memoryPartial ? 'Получена память части контейнеров' : undefined}>{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</span>{project.services.length > 0 && <small className="service-count">Контейнеров: {project.services.length}</small>}</td>
                </tr>
              ))}
            </tbody>
          ))}
          {!visibleCount && <tbody><tr><td className="no-projects" colSpan={3}>{query.trim() ? 'По этому запросу ничего не найдено.' : 'Нет доступных проектов.'}</td></tr></tbody>}
        </table>
      </div>
    </section>
  )
}
