import { Link } from '@tanstack/react-router'
import { AppWindow, Box, Braces, Database, Layers3, Server, Wrench } from 'lucide-react'
import type { Project } from '../../types/shared/inventory'
import { technology } from '../../utils/Project/projectStack'
import { stackSections, type StackSection } from '../../utils/Project/projectTabs'
import { TechnologyCard } from './TechnologyCard'

const sectionIcons = {
  frontend: AppWindow,
  backend: Server,
  database: Database,
  native: Layers3,
  infrastructure: Box,
  tooling: Wrench,
}

export function ProjectStack({ project, section }: { project: Project; section?: StackSection }) {
  const items = project.stack.map(name => {
    const sources = Object.hasOwn(project.technologySources, name) ? project.technologySources[name] : undefined
    return { name, sources, tech: technology(name, project.stack, sources) }
  })
  const available = (Object.keys(stackSections) as StackSection[]).filter(key => items.some(item => item.tech.usage[key]))
  const active = section && available.includes(section) ? section : available[0]

  if (!active) return <p className="project-empty">Технологии проекта пока не определены.</p>

  return (
    <div className="stack-browser">
      <nav className="stack-sections" aria-label="Разделы стека">
        {available.map(key => {
          const Icon = sectionIcons[key]
          return (
            <Link key={key} from="/projects/$environment/$projectName" to="." search={{ tab: 'stack', section: key }} activeOptions={{ exact: true }} resetScroll={false} aria-current={key === active ? 'page' : undefined}>
              <Icon size={16} /> {stackSections[key]}
            </Link>
          )
        })}
      </nav>
      <div className="technologies-heading"><Braces size={18} /><h2>{stackSections[active]}</h2></div>
      <div className="technology-grid">
        {items.map(({ name, tech, sources }) => {
          const usage = tech.usage[active]
          return usage && <TechnologyCard key={name} name={name} tech={tech} usage={usage} sources={sources} />
        })}
      </div>
    </div>
  )
}
