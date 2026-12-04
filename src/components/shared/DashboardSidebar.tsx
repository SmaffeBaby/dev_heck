import { Link } from '@tanstack/react-router'
import { LayoutGrid, LogOut, Network, ShieldCheck, Terminal, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ProjectNavigation } from '../../utils/shared/projectNavigation'
import { ProjectDropdown } from './ProjectDropdown'

export function DashboardSidebar({ email, projects, onOverview, overviewActive, children }: {
  email: string | null
  projects?: ProjectNavigation
  onOverview?: () => void
  overviewActive?: boolean
  children?: ReactNode
}) {
  return (
    <aside className="dash-sidebar">
      <div className="dash-brand"><div className="brand-mark"><Terminal size={20} /></div><strong>dev_check</strong></div>
      <nav className="dash-nav" aria-label="Разделы панели">
        <h2>Окружения</h2>
        <div className="sidebar-overview">
          {onOverview ? (
            <button type="button" aria-pressed={overviewActive} onClick={onOverview}><LayoutGrid size={18} /><span>Обзор</span></button>
          ) : (
            <Link className="sidebar-route" to="/" activeOptions={{ exact: true, includeSearch: false }}><LayoutGrid size={18} /><span>Обзор</span></Link>
          )}
          {projects && <ProjectDropdown sidebar label="Список проектов в обзоре" options={projects} renderOption={(project, close) => (
            <Link to="/projects/$environment/$projectName" params={{ environment: project.environment, projectName: project.label }}
              activeOptions={{ exact: true, includeSearch: false }} onClick={close}>
              <span>{project.label}</span><small>{project.description}</small>
            </Link>
          )} />}
        </div>
        {children}
        <h2 className="sidebar-tools-title">Инструменты</h2>
        <Link className="sidebar-route" to="/ports" activeOptions={{ exact: true, includeSearch: false }}><Network size={18} /><span>Используемые порты</span></Link>
        <Link className="sidebar-route" to="/certificates" activeOptions={{ exact: true, includeSearch: false }}><ShieldCheck size={18} /><span>TLS-сертификаты</span></Link>
        <Link className="sidebar-route" to="/trash" activeOptions={{ exact: true, includeSearch: false }}><Trash2 size={18} /><span>Корзина</span></Link>
      </nav>
      <div className="dash-account">
        <Link to="/account" className="account-profile" aria-label="Настройки профиля" title={email ?? 'Настройки профиля'}
          activeOptions={{ exact: true, includeSearch: false }}>
          <span className="account-avatar" aria-hidden="true">{(email ?? 'D').slice(0, 1).toUpperCase()}</span>
          <span className="account-name">{email ?? 'Пользователь'}</span>
        </Link>
        <form action="/logout" method="post"><button type="submit" title="Выйти" aria-label="Выйти"><LogOut size={17} /></button></form>
      </div>
    </aside>
  )
}
