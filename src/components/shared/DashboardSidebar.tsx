import { Link } from '@tanstack/react-router'
import { Globe, LogOut, Network, ShieldCheck, Terminal, Trash2 } from 'lucide-react'
import type { ServerNavigation } from '../../utils/shared/serverNavigation'
import { SidebarServers } from './SidebarServers'

export function DashboardSidebar({ email, servers }: {
  email: string | null
  servers?: ServerNavigation
}) {
  return (
    <aside className="dash-sidebar">
      <Link to="/" className="dash-brand">
        <span className="brand-mark"><Terminal size={20} aria-hidden="true" /></span>
        <strong>dev_check</strong>
      </Link>
      <nav className="dash-nav" aria-label="Разделы панели">
        <SidebarServers servers={servers} />
        <h2 className="sidebar-tools-title">Инструменты</h2>
        <Link className="sidebar-route" to="/ports" activeOptions={{ exact: true, includeSearch: false }}><Network size={18} /><span>Используемые порты</span></Link>
        <Link className="sidebar-route" to="/certificates" activeOptions={{ exact: true, includeSearch: false }}><ShieldCheck size={18} /><span>TLS-сертификаты</span></Link>
        <Link className="sidebar-route" to="/dns" activeOptions={{ exact: true, includeSearch: false }}><Globe size={18} /><span>DNS-записи</span></Link>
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
