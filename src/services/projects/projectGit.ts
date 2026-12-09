import { notFound, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import type { GitBranchSelection } from '../../types/shared/projectGit'
import { getGitHubConnection } from '../auth/githubAccount.server'
import { isProjectName } from '../../utils/shared/projectName'
import { getCurrentUser } from '../auth/session'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { parseRepository, readGitHubRepository } from './github.server'

const defaultRepositories: Record<string, string[]> = {
  'dev/dev-check': ['SmaffeBaby/dev_heck'],
  'dev/photobank': ['Holodchai/Rosscongres-photobank'],
  'dev/spief_connect': ['Holodchai/spief-connect'],
  'crm/magnat': ['SmaffeBaby/magnatpassword'],
}

function configuredRepositories(key: string) {
  try {
    const config: unknown = JSON.parse(process.env.GITHUB_PROJECT_REPOSITORIES ?? '{}')
    if (config && typeof config === 'object' && Object.hasOwn(config, key)) {
      const value: unknown = (config as Record<string, unknown>)[key]
      if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
    }
  } catch {
    // Invalid optional configuration leaves the known bindings available.
  }
  return defaultRepositories[key] ?? []
}

async function discoverRepositories(environment: 'dev' | 'crm', project: string) {
  try {
    const { code, output } = await runRemotePython(environment, 'project-git.py', [environment, project], { timeout: 7 })
    if (code === 0) return JSON.parse(output) as string[]
  } catch {
    // Projects deployed from archives can use the configured GitHub binding.
  }
  return null
}

export const getProjectGit = createServerFn({ method: 'GET' })
  .validator((input: { environment: string; project: string; selection?: GitBranchSelection }) => {
    if (!input || !((input.environment === 'dev' && isProjectName(input.project))
      || (input.environment === 'crm' && input.project === 'magnat'))) throw notFound()
    const selection = input.selection
    if (selection !== undefined && (!selection || typeof selection.repository !== 'string'
      || !parseRepository(selection.repository) || typeof selection.branch !== 'string'
      || !selection.branch || selection.branch.length > 255 || /[\u0000-\u0020\u007f]/.test(selection.branch))) throw notFound()
    return { environment: input.environment as 'dev' | 'crm', project: input.project, selection }
  })
  .handler(async ({ data }) => {
    const user = await getCurrentUser()
    if (!user) throw redirect({ to: '/login' })
    const { enabled, installationUrl, status, account } = await getGitHubConnection(user.id)
    const configured = configuredRepositories(`${data.environment}/${data.project}`)
    const discovered = await discoverRepositories(data.environment, data.project)
    const trusted = new Set(configured.flatMap(value => {
      const repo = parseRepository(value)
      return repo ? [`${repo.owner}/${repo.name}`.toLowerCase()] : []
    }))
    const repositories = new Map<string, NonNullable<ReturnType<typeof parseRepository>>>()
    for (const value of [...(discovered ?? []), ...configured]) {
      const repo = parseRepository(value)
      if (repo) {
        const slug = `${repo.owner}/${repo.name}`.toLowerCase()
        if (!repositories.has(slug)) repositories.set(slug, repo)
      }
      if (repositories.size === 8) break
    }
    const selection = data.selection
    const entries = [...repositories].filter(([slug]) => !selection || selection.repository.toLowerCase() === slug)
    return {
      connection: { enabled, installationUrl, status, login: account?.login },
      repositories: await Promise.all(entries.map(([slug, repo]) =>
        readGitHubRepository(repo, trusted.has(slug), account?.token, selection?.branch))),
      discoveryUnavailable: discovered === null,
    }
  })
