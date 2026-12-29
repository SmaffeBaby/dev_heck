import { GlassInput } from '../liquid-glass/glass-input'
import { GlassSelect } from '../shared/GlassSelect'
import { GlassButton } from '../liquid-glass/glass-button'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CircleHelp, CirclePause, CirclePlay, CircleStop, ChevronRight, ExternalLink, FolderOpen, Plus, Search } from 'lucide-react'
import { dashboardProjectMetadataQuery } from '../../queries/dashboard'
import type { CertificateCheck, Host, Project } from '../../types/shared/inventory'
import type { Sort } from '../../utils/Dashboard/projectList'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import { bytes } from '../../utils/shared/formatBytes'
import { ProjectDiskSize } from '../Project/ProjectDiskSize'
import { DockerIcon } from '../shared/DockerIcon'
import { StorageMeterPanel } from './StorageMeter'
import { storageColors, percent } from '../shared/StorageRing'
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

const projectStates = {
  running: { icon: CirclePlay, label: 'Запущен' },
  paused: { icon: CirclePause, label: 'Пауза' },
  unknown: { icon: CircleHelp, label: 'Статус неизвестен' },
  stopped: { icon: CircleStop, label: 'Стоп' },
}

function ProjectStatus({ project, host }: { project: Project; host: Host }) {
  const status = project.services.some(service => service.state === 'running') ? 'running'
    : project.services.some(service => service.state === 'paused') ? 'paused'
    : !host.dockerPortsAvailable || project.services.some(service => !service.state) ? 'unknown'
    : 'stopped'
  const { icon: Icon, label } = projectStates[status]

  return (
    <span role="img" className="project-state" data-state={status} aria-label={label} title={label}>
      <Icon size={17} aria-hidden="true" />
    </span>
  )
}

function share(value: number) {
  return value > 0 && value < 0.001 ? '< 0,1%' : percent.format(value)
}

function ContainerMemory({ used, partial, capacity }: {
  used: number | null
  partial: boolean
  capacity?: number
}) {
  const ratio = used !== null && capacity !== undefined && capacity > 0 ? used / capacity : null
  return (
    <div className="container-ram" title={partial ? 'Получена память части контейнеров' : undefined}>
      <div>
        <span className="numeric">{partial ? '≥ ' : ''}{bytes(used)}</span>
        {ratio !== null && <span>{share(ratio)}</span>}
      </div>
      {ratio !== null && (
        <div className="ram-track" aria-hidden="true">
          <div style={{ width: `${Math.min(100, ratio * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

function ProjectDiskChart({ projects }: { projects: Project[] }) {
  const items = projects.flatMap(project =>
    project.diskBytes == null || project.containerDiskBytes == null ? []
      : [{ id: project.path, label: project.name, size: project.diskBytes + project.containerDiskBytes, partial: project.diskPartial }],
  ).sort((a, b) => b.size - a.size).map((item, index) => ({
    ...item, color: storageColors[index % storageColors.length],
  }))
  const total = items.reduce((sum, item) => sum + item.size, 0)
  const incomplete = items.length < projects.length || items.some(item => item.partial)

  if (!total) return null
  return (
    <div className="server-disk-chart">
      <StorageMeterPanel defaultOpen hideTotal title="На диске" items={items} used={total} total={total}
        aria-label={`Место на диске по проектам с контейнерами, около ${bytes(total)}`}
        summary={`≈ ${bytes(total)} с контейнерами`}>
        {incomplete && <p className="storage-note">Доли рассчитаны по доступным замерам.</p>}
      </StorageMeterPanel>
    </div>
  )
}

function ProjectGroupTotals({ host }: { host: Host }) {
  const measuredProjects = host.projects.filter(project => project.diskBytes !== null)
  const allDirectoriesMeasured = measuredProjects.length === host.projects.length
  const directoriesPartial = !allDirectoriesMeasured || measuredProjects.some(project => project.diskPartial)
  const directoryBytes = measuredProjects.reduce((sum, project) => sum + (project.diskBytes ?? 0), 0)
  const complete = allDirectoriesMeasured && measuredProjects.every(project => project.containerDiskBytes != null)
  const containerBytes = measuredProjects.reduce((sum, project) => sum + (project.containerDiskBytes ?? 0), 0)
  const total = complete ? directoryBytes + containerBytes : null
  const approximate = total !== null && (containerBytes > 0 || directoriesPartial)
  const tooltip = complete
    ? 'Сумма по всем проектам сервера. Общие образы и слои могут учитываться повторно. Внешние тома и кэш сборки исключены.'
    : 'Общий размер недоступен. Для части проектов нет сохранённого замера.'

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
      <th scope="row">
        Итого по серверу
        <ProjectDiskChart projects={host.projects} />
      </th>
      <td className="numeric" title={tooltip}>
        <span className="project-disk-number">
          <span>{directoriesPartial && measuredProjects.length > 0 ? '≥ ' : ''}{bytes(measuredProjects.length ? directoryBytes : null)}</span>
          <span>/ {approximate ? '≈ ' : ''}{bytes(total)}</span>
        </span>
      </td>
      <td>
        <ContainerMemory used={memoryBytes} partial={memoryPartial} capacity={host.memory?.totalBytes} />
        {host.memory && host.memory.totalBytes > 0 && <small className="ram-capacity">Всего RAM: {bytes(host.memory.totalBytes)}</small>}
      </td>
      <td><span className="docker-count"><DockerIcon size={20} /> {containersKnown ? containers.size : '—'}</span></td>
    </tr>
  )
}

export function ProjectsTable({ groups, certificates, canCreate, visibleCount, query, onQueryChange, sort, onSortChange }: Props) {
  const { data: websiteMetadata } = useQuery({ ...dashboardProjectMetadataQuery, enabled: visibleCount > 0 })

  return (
    <section aria-label="Проекты" className="dash-section projects-panel">
      <div className="project-toolbar project-controls">
        <GlassInput size="sm" className="project-search" start={<Search size={16} aria-hidden="true" />}
          clearLabel="Очистить поиск" type="search" value={query} onValueChange={onQueryChange} aria-label="Поиск по проекту или стеку" placeholder="Поиск по проекту или стеку" />
        <GlassSelect label="Сортировка проектов" value={sort}
          options={[
            { value: 'name', label: 'По названию' },
            { value: 'diskBytes', label: 'По размеру каталога' },
            { value: 'memoryBytes', label: 'По RAM' },
          ]}
          onChange={value => onSortChange(value as Sort)} />
        {canCreate && <GlassButton asChild material="tinted" size="sm"><Link to="/projects/new" className="project-primary"><Plus size={16} /> Добавить проект</Link></GlassButton>}
        <span className="project-results" role="status">{query.trim() && `Найдено: ${visibleCount}`}</span>
      </div>
      <div className="project-table-wrap">
        <table className="project-table projects-list">
          <thead>
            <tr>
              <th scope="col">Проект</th>
              <th scope="col">Каталог / с контейнерами</th>
              <th scope="col">RAM контейнеров</th>
              <th scope="col">Контейнеры</th>
            </tr>
          </thead>
          {groups.filter(group => group.projects.length > 0).map(({ host, projects }) => (
            <tbody key={host.id}>
              <tr className="project-group"><th scope="rowgroup" colSpan={4}><span><FolderOpen size={15} /> {host.label}</span></th></tr>
              {projects.map(project => {
                const count = project.memoryBytes === null && !project.services.length ? null : project.services.length
                const website = projectWebsite(host.id, project, certificates)
                const metadata = website && websiteMetadata?.[website.url]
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
                          <ProjectStatus project={project} host={host} />
                        </div>
                        {metadata?.description && <p className="project-description">{metadata.description}</p>}
                        <small className="project-path">{project.path}</small>
                      </div>
                    </th>
                    <td className="numeric"><ProjectDiskSize project={project} /></td>
                    <td>
                      <ContainerMemory used={project.memoryBytes} partial={project.memoryPartial} capacity={host.memory?.totalBytes} />
                    </td>
                    <td>
                      <Link className="docker-count" to="/projects/$environment/$projectName"
                        params={{ environment: host.id, projectName: project.name }} search={{ tab: 'containers' }}
                        aria-label={`Контейнеры проекта ${project.name}: ${count ?? 'нет данных'}`}>
                        <DockerIcon size={20} /> {count ?? '—'}
                      </Link>
                    </td>
                  </tr>
                )
              })}
              <ProjectGroupTotals host={host} />
            </tbody>
          ))}
          {!visibleCount && <tbody><tr><td className="no-projects" colSpan={4}>{query.trim() ? 'По этому запросу ничего не найдено.' : 'Нет доступных проектов.'}</td></tr></tbody>}
        </table>
      </div>
    </section>
  )
}
