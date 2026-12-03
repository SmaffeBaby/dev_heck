import { Network } from 'lucide-react'
import { useState } from 'react'
import type { CertificateCheck, Host } from '../../types/shared/inventory'
import { projectPorts, type PortView } from '../../utils/Dashboard/projectPorts'

export function ProjectPortsPanel({ hosts, certificates }: { hosts: Host[]; certificates: CertificateCheck[] }) {
  const [view, setView] = useState<PortView>('published')
  const rows = projectPorts(hosts, certificates, view)
  const partial = hosts.some(host => !host.dockerPortsAvailable)

  return (
    <section id="project-ports" aria-labelledby="project-ports-title" className="dash-section projects-panel project-ports">
      <div className="project-toolbar">
        <div className="project-title"><Network size={18} /><h2 id="project-ports-title">Используемые порты</h2></div>
        <div className="ports-controls" role="group" aria-label="Вид портов">
          <button type="button" aria-pressed={view === 'published'} onClick={() => setView('published')}>Опубликованные и HTTPS</button>
          <button type="button" aria-pressed={view === 'internal'} onClick={() => setView('internal')}>Внутренние Docker</button>
        </div>
      </div>
      {partial && <p className="ports-note" role="status">Данные Docker о портах части ВМ недоступны.</p>}
      {view === 'internal' && <p className="ports-note">Порты, указанные в конфигурации запущенных контейнеров.</p>}
      <div className="project-table-wrap">
        <table className="project-table ports-table">
          <thead>
            <tr>
              <th scope="col">Порт</th>
              <th scope="col">Проект</th>
              <th scope="col">Окружение</th>
              <th scope="col">Контейнер / прокси</th>
              {view === 'published' && <th scope="col">Адрес привязки</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr className="project-row" key={`${row.location}-${row.project}-${row.service}-${row.port}-${row.protocol}-${row.target}`}>
                <th scope="row" className="numeric">
                  <code>{row.port}/{row.protocol}</code>
                  {row.target !== undefined && <small className="ports-target">→ {row.target}/{row.protocol}</small>}
                </th>
                <td>{row.project}</td>
                <td>{row.location}</td>
                <td><code>{row.service}</code></td>
                {view === 'published' && <td><code>{row.addresses.join(', ')}</code></td>}
              </tr>
            ))}
            {!rows.length && <tr><td className="no-projects" colSpan={view === 'published' ? 5 : 4}>Порты для выбранного окружения не найдены.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  )
}
