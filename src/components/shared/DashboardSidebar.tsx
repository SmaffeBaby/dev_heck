import { LogOut, Terminal } from 'lucide-react'
import type { ReactNode } from 'react'

export function DashboardSidebar({ email, children }: { email: string | null; children: ReactNode }) {
  return (
    <aside className="dash-sidebar">
      <div className="dash-brand"><div className="brand-mark"><Terminal size={20} /></div><strong>dev_check</strong></div>
      {children}
      <div className="dash-account">
        <span className="account-avatar" aria-hidden="true">{(email ?? 'D').slice(0, 1).toUpperCase()}</span>
        <span className="account-name" title={email ?? undefined}>{email ?? 'Пользователь'}</span>
        <form action="/logout" method="post"><button type="submit" title="Выйти" aria-label="Выйти"><LogOut size={17} /></button></form>
      </div>
    </aside>
  )
}
