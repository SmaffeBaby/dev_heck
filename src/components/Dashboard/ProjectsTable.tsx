import { useQueries, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRight, ExternalLink, FolderOpen, Plus, Search } from 'lucide-react'
import { dashboardProjectMetadataQuery } from '../../queries/dashboard'
import { projectContainerDiskQuery } from '../../queries/project'
import type { CertificateCheck, Host, Project } from '../../types/shared/inventory'
import type { Sort } from '../../utils/Dashboard/projectList'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import { bytes } from '../../utils/shared/formatBytes'
import { ProjectDiskSize } from '../Project/ProjectDiskSize'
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

function ProjectGroupTotals({ host }: { host: Host }) {
  const measuredProjects = host.projects.filter(project => project.diskBytes !== null)
  const measurements = useQueries({
    queries: measuredProjects.map(project => projectContainerDiskQuery(host.id, project.name)),
  })
  const allDirectoriesMeasured = measuredProjects.length === host.projects.length
  const directoriesPartial = !allDirectoriesMeasured || measuredProjects.some(project => project.diskPartial)
  const directoryBytes = measuredProjects.reduce((sum, project) => sum + (project.diskBytes ?? 0), 0)
  const loading = allDirectoriesMeasured && measurements.some(result => result.isPending)
  const complete = allDirectoriesMeasured && measurements.every(result => result.data !== undefined)
  const containerBytes = measurements.reduce((sum, result) => sum + (result.data ?? 0), 0)
  const total = complete ? directoryBytes + containerBytes : null
  const approximate = total !== null && (containerBytes > 0 || directoriesPartial)
  const tooltip = complete
    ? 'Сумма по всем проектам сервера. Общие образы и слои могут учитываться повторно. Внешние тома и кэш сборки исключены.'
    : loading
      ? 'Измеряем размер контейнеров…'
      : 'Общий размер недоступен. Часть проектов не удалось измерить.'

  const containers = new Map(host.projects.flatMap(project =>
    project.services.map(service => [service.name, service] as const),
  ))
  const memorySamples = Array.from(containers.values(), service => service.memoryBytes)
    .filter(sample => sample !== null)
  const containersKnown = containers.size > 0 || host.projects.some(project => project.memoryBytes !== null)
  const memoryBytes = memorySamples.length > 0 || (containersKnown && containers.size === 0)
    ? memorySamples.reduce((sum, sample) => sum + sample, 0)
    : null
  const memoryPartial = memoryBytes !== null && memorySamples.length < containers.size

  return (
    <tr className="project-row project-total">
      <th scope="row">Итого по серверу</th>
      <td className="numeric" title={tooltip}>
        <span className="project-disk-number">
          <span>{directoriesPartial && measuredProjects.length > 0 ? '≥ ' : ''}{bytes(measuredProjects.length ? directoryBytes : null)}</span>
          <span>/ {approximate ? '≈ ' : ''}{loading ? '…' : bytes(total)}</span>
        </span>
      </td>
      <td>
        <span className="numeric" title={memoryPartial ? 'Получена память части контейнеров' : undefined}>
          {memoryPartial ? '≥ ' : ''}{bytes(memoryBytes)}
        </span>
        {containersKnown && <small className="service-count">Контейнеров: {containers.size}</small>}
      </td>
    </tr>
  )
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
            <option value="name">По названию</option><option value="diskBytes">По размеру каталога</option><option value="memoryBytes">По RAM</option>
          </select>
          {canCreate && <Link to="/projects/new" className="project-primary"><Plus size={16} /> Добавить проект</Link>}
        </div>
      </div>
      <div className="project-table-wrap">
        <table className="project-table">
          <thead><tr><th scope="col">Проект</th><th scope="col">Каталог / с контейнерами</th><th scope="col" title="Суммарная RAM запущенных контейнеров проекта">RAM контейнеров</th></tr></thead>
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
                    <td className="numeric"><ProjectDiskSize project={project} environment={host.id} /></td>
                    <td><span className="numeric" title={project.memoryPartial ? 'Получена память части контейнеров' : undefined}>{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</span>{project.services.length > 0 && <small className="service-count">Контейнеров: {project.services.length}</small>}</td>
                  </tr>
                )
              })}
              <ProjectGroupTotals host={host} />
            </tbody>
          ))}
          {!visibleCount && <tbody><tr><td className="no-projects" colSpan={3}>{query.trim() ? 'По этому запросу ничего не найдено.' : 'Нет доступных проектов.'}</td></tr></tbody>}
        </table>
      </div>
    </section>
  )
}
