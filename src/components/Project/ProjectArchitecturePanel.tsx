import { GlassButton } from '../liquid-glass/glass-button'
import { useQuery } from '@tanstack/react-query'
import { LoaderCircle, Workflow } from 'lucide-react'
import { useState } from 'react'
import { projectArchitectureQuery } from '../../queries/project'
import type { Environment, Project } from '../../types/shared/inventory'
import type { ArchitectureMode } from '../../utils/Project/projectArchitecture'
import { ProjectArchitectureCanvas } from './ProjectArchitectureCanvas'
import { ProjectDomLoading } from './ProjectDomLoading'

export function ProjectArchitecturePanel({ project, environment }: { project: Project; environment: Environment }) {
  const { data, isPending, isFetching, isError, refetch } = useQuery(projectArchitectureQuery(environment, project.name, project.path))
  const [mode, setMode] = useState<ArchitectureMode>()
  const activeMode = mode ?? (data?.connections.length || data?.services.length ? 'services' : 'folders')

  return (
    <>
      <section className="project-info-card dash-section project-architecture" aria-labelledby="project-architecture-heading">
        <h2 id="project-architecture-heading"><Workflow size={18} aria-hidden="true" /> Архитектура проекта</h2>
        {isPending && <p className="architecture-status dash-muted" role="status"><LoaderCircle size={16} className="spin" aria-hidden="true" /> Собираем схему проекта…</p>}
        {isError && (
          <div className="architecture-status" role="status">
            <span className="dash-muted">Не удалось обновить схему проекта.</span>
            <GlassButton size="sm" type="button" className="architecture-retry" disabled={isFetching} onClick={() => void refetch()}>
              {isFetching ? 'Загрузка…' : 'Повторить'}
            </GlassButton>
          </div>
        )}
        {data && <ProjectArchitectureCanvas key={activeMode} data={data} mode={activeMode} onModeChange={setMode} />}
      </section>
      {!!data?.dom?.length && <ProjectDomLoading entries={data.dom} />}
    </>
  )
}
