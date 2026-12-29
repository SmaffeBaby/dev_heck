import { useQuery } from '@tanstack/react-query'
import { Link, useMatch, useRouterState } from '@tanstack/react-router'
import { dashboardProjectMetadataQuery } from '../../queries/dashboard'
import { filterServerNavigation, normalizeServerSearch, type ServerNavigation } from '../../utils/shared/serverNavigation'
import { ProjectFavicon } from './ProjectFavicon'
import { CircleUserRound, Folder, FolderOpen, Globe, LayoutGrid, Search, Server, Wrench, X, Network, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

type Panel = 'search' | 'servers' | 'projects' | 'tools'
const tools = [
  { to: '/ports', icon: Network, label: 'Используемые порты' },
  { to: '/certificates', icon: ShieldCheck, label: 'TLS-сертификаты' },
  { to: '/dns', icon: Globe, label: 'DNS-записи' },
] as const
const menus = [
  { id: 'servers', label: 'Серверы', icon: Server },
  { id: 'projects', label: 'Проекты', icon: FolderOpen },
  { id: 'tools', label: 'Инструменты', icon: Wrench },
] as const
const exact = { exact: true, includeSearch: false } as const

export function DashboardBar({ email, servers }: { email: string | null; servers?: ServerNavigation }) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const panelId = useId()
  const dashboard = useMatch({ from: '/', shouldThrow: false })
  const activeProject = useMatch({ from: '/projects/$environment/$projectName', shouldThrow: false })
  const path = useRouterState({ select: state => state.location.pathname })
  const current = activeProject || dashboard?.search.tab === 'projects' || path === '/projects/new' ? 'projects'
    : dashboard ? 'servers' : tools.some(tool => path === tool.to) ? 'tools' : null

  function close(restore = false) {
    setPanel(null)
    setQuery('')
    if (restore) opener.current?.focus()
  }

  useEffect(() => {
    if (!panel) return
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [panel])

  return (
    <nav ref={root} className="dock" aria-label="Разделы панели">
      <div className="dock-bar">
        <button type="button" className="dock-search-toggle" aria-label={panel === 'search' ? 'Закрыть поиск' : 'Поиск серверов и проектов'}
          aria-expanded={panel === 'search'} aria-controls={panel === 'search' ? panelId : undefined}
          onClick={event => {
            opener.current = event.currentTarget
            if (panel === 'search') close(true)
            else setPanel('search')
          }}>
          {panel === 'search' ? <X /> : <Search />}
        </button>
        {panel === 'search' ? (
          <div className="dock-field">
            <input autoFocus type="search" placeholder="Сервер или проект" aria-label="Сервер или проект"
              value={query} onChange={event => setQuery(event.target.value)} />
            {query && <button type="button" aria-label="Очистить поиск" onClick={() => {
              setQuery('')
              root.current?.querySelector('input')?.focus()
            }}><X size={16} /></button>}
          </div>
        ) : (
          <>
            {menus.map(({ id, icon: Icon, label }) => (
              <button key={id} type="button" className="dock-item" data-active={(panel ?? current) === id}
                aria-expanded={panel === id} aria-controls={panel === id ? panelId : undefined}
                onClick={event => {
                  opener.current = event.currentTarget
                  setPanel(panel === id ? null : id)
                }}>
                <Icon aria-hidden="true" /><span>{label}</span>
              </button>
            ))}
            <Link to="/trash" className="dock-item" activeOptions={exact} onClick={() => close()}>
              <Trash2 aria-hidden="true" /><span>Корзина</span>
            </Link>
            <Link to="/account" className="dock-item" title={email ?? 'Профиль'} activeOptions={exact} onClick={() => close()}>
              <CircleUserRound aria-hidden="true" /><span>Профиль</span>
            </Link>
          </>
        )}
      </div>
      {panel && (
        <div className="dock-panel" id={panelId} onClick={event => {
          if (event.target instanceof Element && event.target.closest('a')) close()
        }}>
          {panel === 'tools' ? tools.map(({ to, icon: Icon, label }) => (
            <Link key={to} to={to} className="dock-route" activeOptions={exact}>
              <Icon size={18} /><span>{label}</span>
            </Link>
          )) : (
            <NavigationResults servers={servers} panel={panel} query={query} />
          )}
        </div>
      )}
    </nav>
  )
}

function NavigationResults({ servers, panel, query }: {
  servers?: ServerNavigation
  panel: Exclude<Panel, 'tools'>
  query: string
}) {
  const dashboard = useMatch({ from: '/', shouldThrow: false })
  const tab = panel === 'projects' ? 'projects' : panel === 'servers' ? dashboard?.search.tab : undefined
  const search = normalizeServerSearch(query)
  const visible = filterServerNavigation(servers ?? [], search)
  const { data: websiteMetadata } = useQuery({
    ...dashboardProjectMetadataQuery,
    enabled: panel !== 'servers' && visible.some(server => server.projects.some(project => project.websiteUrl)),
  })

  return (
    <>
      {!search && (
        <Link className="dock-route" to="/" search={{ tab }} activeOptions={{ exact: true }}>
          <LayoutGrid size={18} /><span>{panel === 'projects' ? 'Все проекты' : 'Все серверы'}</span>
        </Link>
      )}
      {!servers && <p role="status">Загружаем список…</p>}
      {servers && !visible.length && <p role="status">{search ? 'Ничего не найдено' : 'Нет серверов'}</p>}
      {visible.map(server => (
        <div key={server.id} className="dock-group">
          <Link className="dock-route dock-server" to="/" search={{ server: server.id, tab }}
            activeOptions={{ exact: true }}>
            <Server size={17} /><span>{server.label}<small>{server.hostname}</small></span>
            <strong>{server.available ? server.projects.length : '—'}</strong>
          </Link>
          {panel !== 'servers' && (
            <ul>
              {server.projects.map(({ name, websiteUrl }) => {
                const favicon = websiteUrl && websiteMetadata?.[websiteUrl]?.favicon
                return (
                  <li key={name}>
                    <Link className="dock-route" to="/projects/$environment/$projectName"
                      params={{ environment: server.id, projectName: name }} activeOptions={{ exact: true, includeSearch: false }}>
                      {favicon && <ProjectFavicon src={favicon} size={16} lazy />}
                      <Folder size={16} aria-hidden="true" /><span>{name}</span>
                    </Link>
                  </li>
                )
              })}
              {!server.projects.length && <li className="dock-empty">{server.available ? 'Проектов пока нет' : 'Сервер недоступен'}</li>}
            </ul>
          )}
        </div>
      ))}
    </>
  )
}
