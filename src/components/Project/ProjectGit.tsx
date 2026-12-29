import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { GlassSelect } from '../shared/GlassSelect'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { Copy, ExternalLink, GitBranch, GitCommitHorizontal, RefreshCw, Users, Workflow } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { projectGitQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import type { GitBranchSelection, GitHubRepository } from '../../types/shared/projectGit'

import { GitHubIcon } from '../shared/GitHubIcon'
import { githubAccessMessages, githubConnectionMessages } from '../../utils/shared/githubConnection'

const projectRoute = getRouteApi('/projects/$environment/$projectName')

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short',
})

const runLabels: Record<string, string> = {
  success: 'Успешно', failure: 'Ошибка', cancelled: 'Отменён', timed_out: 'Тайм-аут',
  queued: 'В очереди', in_progress: 'Выполняется', waiting: 'Ожидает',
  pending: 'Ожидает', requested: 'Запрошен', completed: 'Завершён', skipped: 'Пропущен',
  neutral: 'Нейтральный', action_required: 'Требует действия', stale: 'Устарел',
  startup_failure: 'Ошибка запуска',
}

const availabilityLabels = {
  restricted: 'GitHub не предоставил доступ к этому репозиторию.',
  'rate-limited': 'Достигнут лимит запросов GitHub. Данные появятся после восстановления лимита.',
  unavailable: 'Данные репозитория временно недоступны.',
}

function GitHubAccessHelp({ repository, login, installationUrl }: {
  repository: GitHubRepository
  login?: string
  installationUrl?: string
}) {
  const owner = `@${repository.owner}`
  const slug = `${repository.owner}/${repository.name}`
  const needsInstallation = repository.accessIssue !== 'reconnect' && repository.accessIssue !== 'organization-policy'
  const isOwner = login?.toLowerCase() === repository.owner.toLowerCase()
  const messages = {
    reconnect: 'GitHub отклонил текущую авторизацию. Переподключите аккаунт в настройках профиля.',
    'installation-missing': `GitHub не показывает вашему аккаунту установку приложения у ${owner}.`,
    'repository-missing': `GitHub показывает установку у ${owner}. Репозиторий ${slug} отсутствует в списке доступных для этой установки.`,
    'installation-suspended': `Установка GitHub App у ${owner} приостановлена.`,
    'organization-policy': 'Организация GitHub требует авторизацию через SSO. Подтвердите её на GitHub и обновите данные.',
  }

  return (
    <div className="git-access-help">
      <p className="dash-muted" role="status">{repository.accessIssue
        ? messages[repository.accessIssue] : availabilityLabels.restricted}</p>
      {login && needsInstallation && (
        <p>{isOwner
          ? `Откройте настройки установки GitHub App и разрешите чтение ${slug}. Затем нажмите «Обновить».`
          : `Попросите владельца ${owner} установить GitHub App или добавить ${slug} в уже установленное приложение. После подтверждения нажмите «Обновить».`}</p>
      )}
      {!login && <p>Подключите GitHub в настройках профиля.</p>}
      {login && installationUrl && needsInstallation && (
        <div className="git-access-actions">
          <GitLink href={installationUrl}>Открыть установку на GitHub <ExternalLink size={14} aria-hidden="true" /></GitLink>
          {!isOwner && <GlassButton size="sm" pull={false} className="refresh-button" type="button" onClick={() =>
            void Promise.resolve().then(() => navigator.clipboard.writeText(installationUrl))
              .then(() => toast.success('Ссылка скопирована.'), () => toast.error('Не удалось скопировать ссылку.'))}>
            <Copy size={14} /> Скопировать ссылку для владельца
          </GlassButton>}
        </div>
      )}
    </div>
  )
}

function GitLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
}

function GitDate({ value }: { value: string }) {
  return value && Number.isFinite(Date.parse(value))
    ? <time dateTime={value}>{dateFormat.format(new Date(value))}</time>
    : null
}

function GitSection<T>({ title, icon, href, items, empty, renderItem }: {
  title: string
  icon: ReactNode
  href: string
  items: T[] | null
  empty: string
  renderItem: (item: T) => ReactNode
}) {
  return (
    <section className="project-info-card git-section">
      <div className="git-section-heading">
        <h3>{icon}{title}</h3>
        <GitLink href={href}>На GitHub <ExternalLink size={13} aria-hidden="true" /></GitLink>
      </div>
      {items?.length
        ? <ul className="project-info-list">{items.map(renderItem)}</ul>
        : <p className="dash-muted">{items === null ? 'GitHub не предоставил данные для этого раздела.' : empty}</p>}
    </section>
  )
}

function RepositoryDetails({ repository, url, branch: activeBranch, pending, selectBranch }: {
  repository: GitHubRepository
  url: string
  branch: string | undefined
  pending: boolean
  selectBranch: (branch: string) => void
}) {
  const branches = repository.branches && repository.defaultBranch
    ? [...new Set([repository.defaultBranch, ...repository.branches])]
    : repository.branches
  const branchUrl = activeBranch ? encodeURIComponent(activeBranch) : undefined
  return (
    <div className="git-sections">
      <GitSection title="Ветки" icon={<GitBranch size={16} />} href={`${url}/branches`}
        items={branches} empty="Веток пока нет." renderItem={branch => (
          <li key={branch}>
            <button type="button" className="git-branch-button" aria-pressed={activeBranch === branch}
              onClick={() => selectBranch(branch)}>{branch}</button>
            <div className="git-branch-links">
              {repository.defaultBranch === branch && <span className="git-tag">Основная</span>}
              <GitLink href={`${url}/tree/${encodeURIComponent(branch)}`}><ExternalLink size={14} aria-hidden="true" />
                <span className="sr-only">Ветка {branch} на GitHub</span>
              </GitLink>
            </div>
          </li>
        )} />
      <GitSection title={activeBranch ? `Коммиты · ${activeBranch}` : 'Последние коммиты'} icon={<GitCommitHorizontal size={16} />} href={branchUrl ? `${url}/commits/${branchUrl}` : `${url}/commits`}
        items={pending ? [] : repository.commits} empty={pending ? 'Загружаем коммиты…' : 'Коммитов пока нет.'} renderItem={commit => (
          <li key={commit.sha}>
            <div><strong><GitLink href={`${url}/commit/${encodeURIComponent(commit.sha)}`}>{commit.title || commit.sha.slice(0, 7)}</GitLink></strong>
              <small>{commit.author} <GitDate value={commit.date} /></small></div>
            <code>{commit.sha.slice(0, 7)}</code>
          </li>
        )} />
      <GitSection title={activeBranch ? `GitHub Actions · ${activeBranch}` : 'GitHub Actions'} icon={<Workflow size={16} />} href={activeBranch ? `${url}/actions?query=${encodeURIComponent(`branch:${activeBranch}`)}` : `${url}/actions`}
        items={pending ? [] : repository.runs} empty={pending ? 'Загружаем запуски…' : 'Запусков Actions в этой ветке пока нет.'} renderItem={run => (
          <li key={run.id}>
            <div><strong><GitLink href={`${url}/actions/runs/${run.id}`}>{run.name}</GitLink></strong>
              <small>{run.branch} <GitDate value={run.date} /></small></div>
            <span className={`git-tag ${run.status === 'success' ? 'git-tag-success' : run.status === 'failure' ? 'git-tag-failure' : ''}`}>
              {runLabels[run.status] ?? run.status}
            </span>
          </li>
        )} />
      <GitSection title="Участники" icon={<Users size={16} />} href={`${url}/graphs/contributors`}
        items={repository.contributors} empty="Участников с коммитами пока нет." renderItem={user => (
          <li key={user.login}>
            <strong><GitLink href={`https://github.com/${encodeURIComponent(user.login)}`}>@{user.login}</GitLink></strong>
            <small>{user.contributions.toLocaleString('ru-RU')} · коммиты</small>
          </li>
        )} />
    </div>
  )
}

export function ProjectGit({ environment, project }: { environment: Environment; project: string }) {
  const { data, isPending, isError, isFetching, refetch } = useQuery(projectGitQuery(environment, project))
  const { github } = projectRoute.useSearch()
  const [selected, setSelected] = useState('')
  const [selection, setSelection] = useState<GitBranchSelection>()
  const repositories = data?.repositories ?? []
  const repository = repositories.find(item => `${item.owner}/${item.name}` === selected) ?? repositories[0]
  const slug = repository ? `${repository.owner}/${repository.name}` : ''
  const url = `https://github.com/${slug}`
  const selectedBranch = selection?.repository === slug ? selection : undefined
  const branchQuery = useQuery({
    ...projectGitQuery(environment, project, selectedBranch),
    enabled: Boolean(selectedBranch),
  })
  const filteredRepository = selectedBranch
    ? branchQuery.data?.repositories.find(item => `${item.owner}/${item.name}` === slug)
    : repository
  const branch = selectedBranch?.branch ?? repository?.activeBranch ?? repository?.defaultBranch
  const connection = data?.connection

  return (
    <div className="git-panel">
      <section className="project-info-card">
        <div className="container-toolbar">
          <h2><GitHubIcon /> Репозиторий GitHub</h2>
          <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={isFetching} onClick={() => { void refetch(); if (selectedBranch) void branchQuery.refetch() }}>
            <RefreshCw size={15} /> Обновить
          </GlassButton>
        </div>
        {isPending && <p className="dash-muted" role="status">Загружаем данные GitHub…</p>}
        {isError && <p className="dash-alert" role="alert">Не удалось загрузить данные GitHub.</p>}
        {data && !repository && <p className="dash-muted">{data.discoveryUnavailable
          ? 'Не удалось проверить Git-репозитории на сервере.'
          : 'У проекта не найден связанный репозиторий GitHub.'}</p>}
        {github && <p className="dash-alert" role="status">{githubConnectionMessages[github]}</p>}
        {data && (
          <div className="git-account">
            {connection?.login && <GitLink href={`https://github.com/${connection.login}`}>Аккаунт GitHub @{connection.login}</GitLink>}
            <Link to="/account">{connection?.login ? 'Настроить подключение в профиле' : 'Подключить GitHub в настройках профиля'}</Link>
            {(connection?.status === 'reconnect' || connection?.status === 'unavailable') &&
              <p className="dash-muted" role="status">{githubAccessMessages[connection.status]}</p>}
          </div>
        )}
        {repository && (
          <>
            <div className="git-repo-links">
              {repositories.length > 1 && (
                <GlassSelect label="Репозиторий GitHub" value={slug}
                  options={repositories.map(({ owner, name }) => ({ value: `${owner}/${name}`, label: `${owner}/${name}` }))}
                  onChange={value => { setSelected(value); setSelection(undefined) }} />
              )}
              <GitLink href={url}>{slug} <ExternalLink size={14} aria-hidden="true" /></GitLink>
              <GitLink href={`https://github.com/${repository.owner}`}>Аккаунт @{repository.owner} <ExternalLink size={14} aria-hidden="true" /></GitLink>
            </div>
            {repository.state !== 'ready' && (
              <>
                {repository.state === 'restricted'
                  ? <GitHubAccessHelp key={slug} repository={repository} login={connection?.login} installationUrl={connection?.installationUrl} />
                  : <p className="dash-muted" role="status">{availabilityLabels[repository.state]}</p>}
                <div className="git-repo-links">
                  <GitLink href={`${url}/branches`}>Ветки</GitLink>
                  <GitLink href={`${url}/commits`}>Коммиты</GitLink>
                  <GitLink href={`${url}/actions`}>GitHub Actions</GitLink>
                  <GitLink href={`${url}/graphs/contributors`}>Участники</GitLink>
                </div>
              </>
            )}
          </>
        )}
      </section>
      {selectedBranch && branchQuery.isError && <p className="dash-alert" role="alert">Не удалось загрузить ветку.</p>}
      {repository?.state === 'ready' && (
        <RepositoryDetails repository={selectedBranch
          ? { ...repository, commits: filteredRepository?.commits ?? null, runs: filteredRepository?.runs ?? null }
          : repository}
          url={url} branch={branch} pending={Boolean(selectedBranch) && branchQuery.isPending}
          selectBranch={name => setSelection(name === repository.defaultBranch ? undefined : { repository: slug, branch: name })} />
      )}
    </div>
  )
}
