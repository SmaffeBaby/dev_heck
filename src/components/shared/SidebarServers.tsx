import { useQuery } from '@tanstack/react-query'
import { Link, useMatch } from '@tanstack/react-router'
import { ChevronDown, Folder, LayoutGrid, Search, Server, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { dashboardProjectMetadataQuery } from '../../queries/dashboard'
import type { Environment } from '../../types/shared/inventory'
import { filterServerNavigation, normalizeServerSearch, type ServerNavigation } from '../../utils/shared/serverNavigation'
import { ProjectFavicon } from './ProjectFavicon'

const exact = { exact: true } as const

export function SidebarServers({ servers }: { servers?: ServerNavigation }) {
  const [query, setQuery] = useState('')
  const [serversOpen, setServersOpen] = useState(true)
  const [projectsOpen, setProjectsOpen] = useState<Partial<Record<Environment, boolean>>>({})
  const searchInput = useRef<HTMLInputElement>(null)
  const treeId = useId()
  const dashboard = useMatch({ from: '/', shouldThrow: false })
  const tab = dashboard?.search.tab
  const activeProject = useMatch({ from: '/projects/$environment/$projectName', shouldThrow: false })
  const search = normalizeServerSearch(query)
  const visible = filterServerNavigation(servers ?? [], search)
  const { data: websiteMetadata } = useQuery({
    ...dashboardProjectMetadataQuery,
    enabled: Boolean(servers?.some(server => server.projects.some(project => project.websiteUrl))),
  })

  function updateSearch(value: string) {
    setQuery(value)
    setProjectsOpen({})
    if (value.trim()) setServersOpen(true)
  }

  return (
    <div className="sidebar-servers">
      <div className="sidebar-search">
        <Search size={16} aria-hidden="true" />
        <input ref={searchInput} type="search" aria-label="Поиск серверов и проектов" placeholder="Сервер или проект"
          disabled={!servers} value={query} onChange={event => updateSearch(event.target.value)} onKeyDown={event => {
            if (event.key === 'Escape' && query) {
              event.preventDefault()
              updateSearch('')
            }
          }} />
        {query && <button type="button" aria-label="Очистить поиск" onClick={() => {
          updateSearch('')
          searchInput.current?.focus()
        }}><X size={14} aria-hidden="true" /></button>}
      </div>

      <div className="sidebar-server-row">
        <Link className="sidebar-route" to="/" search={{ tab }} activeOptions={exact}>
          <LayoutGrid size={18} aria-hidden="true" /><span>Серверы</span>
        </Link>
        <button type="button" className="sidebar-disclosure" aria-label="Список серверов" aria-expanded={serversOpen}
          aria-controls={treeId} disabled={!servers} onClick={() => setServersOpen(!serversOpen)}>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>

      <ul className="sidebar-server-list" id={treeId} hidden={!serversOpen}>
        {visible.map(server => {
          const projectListId = `${treeId}-${server.id}`
          const expanded = projectsOpen[server.id] ?? (Boolean(search) || activeProject?.params.environment === server.id)

          return (
            <li key={server.id}>
              <div className="sidebar-server-row">
                <Link className="sidebar-route sidebar-server-link" to="/"
                  search={{ server: server.id, tab }} activeOptions={exact}>
                  <Server size={18} aria-hidden="true" /><span>{server.label}</span>
                  <small>{server.available ? server.projects.length : '—'}</small>
                </Link>
                <button type="button" className="sidebar-disclosure" aria-label={`Проекты ${server.label}`}
                  aria-expanded={expanded} aria-controls={projectListId} onClick={() => {
                    setProjectsOpen(previous => ({ ...previous, [server.id]: !expanded }))
                  }}>
                  <ChevronDown size={16} aria-hidden="true" />
                </button>
              </div>
              <ul className="sidebar-project-list" id={projectListId} hidden={!expanded}>
                {server.projects.map(({ name, websiteUrl }) => {
                  const favicon = websiteUrl && websiteMetadata?.[websiteUrl]?.favicon
                  return (
                    <li key={name}>
                      <Link className="sidebar-route" to="/projects/$environment/$projectName"
                        params={{ environment: server.id, projectName: name }} activeOptions={{ exact: true, includeSearch: false }}>
                        {favicon && <ProjectFavicon src={favicon} size={14} lazy />}
                        <Folder size={14} aria-hidden="true" /><span>{name}</span>
                      </Link>
                    </li>
                  )
                })}
                {!server.projects.length && <li className="sidebar-search-empty">{server.available ? 'Проектов пока нет' : 'Сервер недоступен'}</li>}
              </ul>
            </li>
          )
        })}
      </ul>
      {servers && serversOpen && visible.length === 0 && <p className="sidebar-search-empty" role="status">{search ? 'Ничего не найдено' : 'Нет серверов'}</p>}
    </div>
  )
}
