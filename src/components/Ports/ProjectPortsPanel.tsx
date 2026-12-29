import { GlassTabs } from '../liquid-glass/glass-tabs'
import { useState } from 'react'
import type { CertificateCheck, Host } from '../../types/shared/inventory'
import { projectPorts, type PortView } from '../../utils/Dashboard/projectPorts'
import { groupByProject, type ProjectOrder } from '../../utils/shared/projectGroups'
import { ProjectOrderSelect } from '../shared/ProjectOrderSelect'
import { ProjectFilter } from '../shared/ProjectFilter'

export function ProjectPortsPanel({ hosts, certificates }: { hosts: Host[]; certificates: CertificateCheck[] }) {
  const [view, setView] = useState<PortView>('published')
  const [order, setOrder] = useState<ProjectOrder>('asc')
  const [selected, setSelected] = useState('')
  const identify = (row: ReturnType<typeof projectPorts>[number]) => ({ id: row.projectKey, label: row.project })
  const rows = projectPorts(hosts, certificates, view)
  const groups = groupByProject(rows, identify, order).filter(group => !selected || group.id === selected)
  const options = groupByProject([...rows, ...projectPorts(hosts, certificates, view === 'published' ? 'internal' : 'published')], identify, 'asc')
  const columns = view === 'published' ? 4 : 3
  const partial = hosts.some(host => !host.dockerPortsAvailable)

  return (
    <section id="project-ports" aria-label="Список портов" className="dash-section projects-panel project-ports">
      <div className="project-toolbar">
        <GlassTabs size="sm" className="app-segments ports-controls" aria-label="Вид портов"
          value={view} onValueChange={value => setView(value === 'internal' ? 'internal' : 'published')}
          options={[
            { value: 'published', label: 'Опубликованные и HTTPS' },
            { value: 'internal', label: 'Внутренние Docker' },
          ]} />
        <div className="certificate-toolbar">
          <ProjectFilter options={options} selected={selected} onChange={setSelected} />
          <ProjectOrderSelect order={order} onChange={setOrder} />
        </div>
      </div>
      {partial && <p className="ports-note" role="status">Данные Docker о портах части ВМ недоступны.</p>}
      {view === 'internal' && <p className="ports-note">Порты, указанные в конфигурации запущенных контейнеров.</p>}
      <div className="project-table-wrap">
        <table className="project-table ports-table">
          <thead>
            <tr>
              <th scope="col">Порт</th>
              <th scope="col">Окружение</th>
              <th scope="col">Контейнер / прокси</th>
              {view === 'published' && <th scope="col">Адрес привязки</th>}
            </tr>
          </thead>
          {groups.map(group => (
            <tbody key={group.id}>
              <tr className="project-group"><th scope="rowgroup" colSpan={columns}>{group.label}</th></tr>
              {group.items.map(row => (
                <tr className="project-row" key={`${row.location}-${row.project}-${row.service}-${row.port}-${row.protocol}-${row.target}`}>
                  <th scope="row" className="numeric">
                    <code>{row.port}/{row.protocol}</code>
                    {row.target !== undefined && <small className="ports-target">→ {row.target}/{row.protocol}</small>}
                  </th>
                  <td>{row.location}</td>
                  <td><code>{row.service}</code></td>
                  {view === 'published' && <td><code>{row.addresses.join(', ')}</code></td>}
                </tr>
              ))}
            </tbody>
          ))}
          {!groups.length && <tbody><tr><td className="no-projects" colSpan={columns}>Порты для проектов не найдены.</td></tr></tbody>}
        </table>
      </div>
    </section>
  )
}
