import { GlassButton } from '../components/liquid-glass/glass-button'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { ExternalLink, LogOut, Unlink, UserRound } from 'lucide-react'
import { DashboardBar } from '../components/shared/DashboardBar'
import { GitHubIcon } from '../components/shared/GitHubIcon'
import { dashboardQuery } from '../queries/dashboard'
import { githubAccessMessages, githubConnectionMessages } from '../utils/shared/githubConnection'
import { serverNavigation } from '../utils/shared/serverNavigation'

const route = getRouteApi('/account')

export function AccountPage() {
  const { email, github } = route.useLoaderData()
  const { github: message } = route.useSearch()
  const { data: dashboard } = useQuery(dashboardQuery)

  return (
    <div className="dashboard-shell">
      <DashboardBar email={email} servers={dashboard && serverNavigation(dashboard.inventory)} />
      <main className="dash-main">
        <div className="dash-content">
          <header className="page-heading">
            <h1>Настройки профиля</h1>
            <form action="/logout" method="post"><GlassButton className="refresh-button" size="sm" type="submit"><LogOut size={16} /> Выйти</GlassButton></form>
          </header>
          <div className="profile-settings">
            <section className="project-info-card">
              <h2><UserRound size={18} /> Профиль</h2>
              <dl className="profile-details">
                <dt>Электронная почта</dt>
                <dd>{email ?? 'Не указана'}</dd>
              </dl>
            </section>
            <section className="project-info-card">
              <h2><GitHubIcon /> GitHub</h2>
              {message && <p className="dash-alert" role="status">{githubConnectionMessages[message]}</p>}
              {github.login ? (
                <p className="profile-github-status">Аккаунт GitHub{' '}
                  <a href={`https://github.com/${github.login}`} target="_blank" rel="noopener noreferrer">
                    @{github.login} <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </p>
              ) : (
                <p className="dash-muted">Подключите GitHub, чтобы просматривать доступные вашему аккаунту ветки, коммиты и запуски Actions.</p>
              )}
              {(github.status === 'reconnect' || github.status === 'unavailable') &&
                <p className="dash-muted" role="status">{githubAccessMessages[github.status]}</p>}
              {!github.enabled && !github.canSetUp && <p className="dash-muted">Откройте панель по HTTPS, чтобы подключить GitHub.</p>}
              <div className="profile-github-actions">
                {(!github.login || github.status === 'reconnect') && (
                  <form action={github.canSetUp ? "/github/setup" : "/github/account"} method="post">
                    <input type="hidden" name="returnTo" value="account" />
                    <GlassButton material="tinted" size="sm" type="submit" className="project-primary" name="intent" value="connect" disabled={!github.enabled && !github.canSetUp}>
                      <GitHubIcon size={16} /> {github.login ? 'Подключить GitHub заново' : 'Подключить GitHub'}
                    </GlassButton>
                  </form>
                )}
                {github.login && <form action="/github/account" method="post">
                  <input type="hidden" name="returnTo" value="account" />
                  <GlassButton size="sm" pull={false} type="submit" className="refresh-button" name="intent" value="disconnect">
                    <Unlink size={16} /> Отключить GitHub
                  </GlassButton>
                </form>}
                {github.installationUrl && (
                  <a href={github.installationUrl} target="_blank" rel="noopener noreferrer">
                    Установить приложение GitHub <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
