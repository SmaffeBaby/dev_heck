import { GlassCard } from '../liquid-glass/glass-card'
import { ProjectStorageChart } from './ProjectStorageChart'
import { FolderOpen, HardDrive, MemoryStick } from 'lucide-react'
import { lazy, Suspense } from 'react'
import type { Environment, Host, Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'
import { MachineHistoryLoading } from '../Dashboard/DashboardLoading'
import { DockerIcon } from '../shared/DockerIcon'
import { ProjectArchitecturePanel } from './ProjectArchitecturePanel'
import { ProjectDiskSize } from './ProjectDiskSize'
import { ProjectWebsiteMetrics } from './ProjectWebsiteMetrics'

const ProjectHistoryCharts = lazy(() => import('./ProjectHistoryCharts'))

interface Props {
  project: Project
  environment: Environment
  websiteUrl?: string
  ramTotalBytes?: number
  cpuInfo?: Host['cpuInfo']
}

export function ProjectOverview({ project, environment, websiteUrl, ramTotalBytes, cpuInfo }: Props) {
  return (
    <>
      <section className="summary-grid" aria-label="Ресурсы проекта">
        <GlassCard className="summary-card">
          <div className="summary-label"><HardDrive size={18} /> Размер каталога</div>
          <ProjectDiskSize project={project} showDetails />
        </GlassCard>
        <GlassCard className="summary-card">
          <div className="summary-label"><MemoryStick size={18} /> RAM контейнеров</div>
          <div className="summary-number">{project.memoryPartial ? '≥ ' : ''}{bytes(project.memoryBytes)}</div>
        </GlassCard>
        <GlassCard className="summary-card">
          <div className="summary-label"><DockerIcon /> Запущенные контейнеры</div>
          <div className="summary-number">{project.memoryBytes === null && !project.services.length ? '—' : project.services.length}</div>
        </GlassCard>
      </section>
      <ProjectWebsiteMetrics environment={environment} project={project.name} url={websiteUrl} />
      <Suspense fallback={<MachineHistoryLoading />}>
        <ProjectHistoryCharts environment={environment} project={project.name} ramTotalBytes={ramTotalBytes} cpuInfo={cpuInfo} services={project.services} />
      </Suspense>
      <ProjectStorageChart project={project} />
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
      <ProjectArchitecturePanel project={project} environment={environment} />
    </>
  )
}
