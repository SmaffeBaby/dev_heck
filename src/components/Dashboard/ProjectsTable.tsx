import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight, ExternalLink, FolderOpen, Plus, Search } from 'lucide-react'
import { dashboardProjectMetadataQuery } from '../../queries/dashboard'
import type { CertificateCheck, Host, Project } from '../../types/shared/inventory'
import type { Sort } from '../../utils/Dashboard/projectList'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import { bytes } from '../../utils/shared/formatBytes'
import { ProjectFavicon } from '../shared/ProjectFavicon'

interface Props {
  groups: { host: Host; projects: Project[] }[]
  certificates: CertificateCheck[]
  canCreate: boolean
  visibleCount: number
  query: string
  onQueryChange: (value: string) => void
  sort: Sort
  onSortChange: (value: Sort) => void
}

export function ProjectsTable({ groups, certificates, canCreate, visibleCount, query, onQueryChange, sort, onSortChange }: Props) {
  const { data: websiteMetadata } = useQuery({ ...dashboardProjectMetadataQuery, enabled: visibleCount > 0 })

  return (
    <section aria-labelledby="projects-title" className="dash-section projects-panel">
      <div className="project-toolbar">
        <div className="project-title"><h2 id="projects-title">Проекты</h2><span>{visibleCount}</span></div>
        <div className="project-controls">
          <label className="project-search"><Search size={16} /><input type="search" value={query} onChange={event => onQueryChange(event.target.value)} aria-label="Поиск по проекту или стеку" placeholder="Поиск по проекту или стеку" /></label>
          <select aria-label="Сортировка проектов" value={sort} onChange={event => onSortChange(event.target.value as Sort)}>
            <option value="name">По названию</option><option value="diskBytes">По размеру</option><option value="memoryBytes">По RAM</option>
          </select>
          {canCreate && <Link to="/projects/new" className="project-primary"><Plus size={16} /> Добавить проект</Link>}
        </div>
      </div>
      <div className="project-table-wrap">
        <table className="project-table">
          <thead><tr><th scope="col">Проект</th><th scope="col" title="Место на диске, занятое каталогом проекта">Размер каталога</th><th scope="col" title="Суммарная RAM запущенных контейнеров проекта">RAM контейнеров</th></tr></thead>
          {groups.filter(group => group.projects.length > 0).map(({ host, projects }) => (
            <tbody key={host.id}>
              <tr className="project-group"><th scope="rowgroup" colSpan={3}><span><FolderOpen size={15} /> {host.label}</span></th></tr>
              {projects.map(project => {
                const website = projectWebsite(host.id, project, certificates)
                const metadata = website && websiteMetadata?.[website.url]
                const status = project.services.length ? 'online' : host.dockerPortsAvailable ? 'off' : 'unknown'
                return (
                  <tr key={project.path} className="project-row">
                    <th scope="row">
                      <div className="project-identity">
                        <div className="project-links">
                          <Link to="/projects/$environment/$projectName" params={{ environment: host.id, projectName: project.name }} className="project-name">
                            <ChevronRight size={15} aria-hidden="true" />
                            {metadata?.favicon && <ProjectFavicon src={metadata.favicon} lazy />}
                            <strong>{project.name}</strong>
                          </Link>
                          {website && (
                            <a className="project-site-link" href={website.url} target="_blank" rel="noopener noreferrer" aria-label={`${website.label} проекта ${project.name} в новой вкладке`}>
                              <ExternalLink size={13} aria-hidden="true" /> {website.label}
                            </a>
                          )}
                          <span className="project-runtime-status" data-status={status}>
                            {status === 'online' ? 'В сети' : status === 'off' ? 'Выключен' : 'Статус неизвестен'}
                          </span>
                        </div>
                        {metadata?.description && <p className="project-description">{metadata.description}</p>}
                        <small className="project-path">{project.path}</small>
                      </div>
                    </th>
                    <td className="numeric" title={project.diskPartial ? 'Часть каталога недоступна для измерения' : undefined}>{project.diskPartial ? '≥ ' : ''}{bytes(project.diskBytes)}</td>
                    <td><span className="numeric" title={project.memoryPartial ? 'Получена память части контейнеров' : undefined}>{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</span>{project.services.length > 0 && <small className="service-count">Контейнеров: {project.services.length}</small>}</td>
                  </tr>
                )
              })}
            </tbody>
          ))}
          {!visibleCount && <tbody><tr><td className="no-projects" colSpan={3}>{query.trim() ? 'По этому запросу ничего не найдено.' : 'Нет доступных проектов.'}</td></tr></tbody>}
        </table>
      </div>
    </section>
  )
}
