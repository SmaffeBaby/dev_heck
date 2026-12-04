import type { GitHubRepository } from '../../types/shared/projectGit'

type RepositoryRef = Pick<GitHubRepository, 'owner' | 'name'>
type RepositorySections = Pick<GitHubRepository, 'branches' | 'commits' | 'runs' | 'contributors'>

const cacheTime = 5 * 60_000
const cache = new Map<string, { expires: number; request: Promise<GitHubRepository> }>()

export function parseRepository(value: string): RepositoryRef | undefined {
  const match = /^([a-z\d][a-z\d-]{0,38})\/([a-z\d_.-]{1,100})$/i.exec(value.trim())
  if (match && match[2] !== '.' && match[2] !== '..') return { owner: match[1], name: match[2] }
}

interface GitHubEndpoints {
  '': { default_branch: string }
  '/branches': { name: string }[]
  '/commits': { sha: string; commit: { message: string; author: { name: string; date: string } }; author?: { login: string } | null }[]
  '/actions/runs': { workflow_runs: { id: number; name: string; head_branch: string | null; status: string; conclusion: string | null; created_at: string }[] }
  '/contributors': { login: string; contributions: number }[]
}

async function requestGitHub<T>(path: string, token?: string, parameters?: Record<string, string>) {
  const url = new URL(`https://api.github.com${path}`)
  for (const [name, value] of Object.entries(parameters ?? {})) url.searchParams.set(name, value)
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'dev-check',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(6000),
  })
  const limited = response.status === 429 || (response.status === 403 && (
    response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')
  ))
  return {
    status: response.status,
    limited,
    ssoRequired: response.headers.get('x-github-sso')?.includes('required') ?? false,
    nextPage: response.headers.get('link')?.includes('rel="next"') ?? false,
    data: response.ok && response.status !== 204 ? await response.json() as T : undefined,
  }
}

function githubRequest<Path extends keyof GitHubEndpoints>(
  repo: RepositoryRef, path: Path, limit: number, token?: string, parameters?: Record<string, string>,
) {
  return requestGitHub<GitHubEndpoints[Path]>(`/repos/${repo.owner}/${repo.name}${path}`, token, {
    ...(limit ? { per_page: String(limit) } : {}),
    ...parameters,
  })
}

async function diagnoseInstallation(repo: RepositoryRef, token: string): Promise<GitHubRepository['accessIssue']> {
  const owner = repo.owner.toLowerCase()
  const fullName = `${owner}/${repo.name.toLowerCase()}`
  type Installation = { id: number; account: { login: string } | null; suspended_at: string | null }
  let installation: Installation | undefined
  for (let page = 1; page <= 5; page++) {
    const result = await requestGitHub<{ installations: Installation[] }>(
      '/user/installations', token, { per_page: '100', page: String(page) },
    )
    if (!result.data) return result.ssoRequired ? 'organization-policy' : undefined
    installation = result.data.installations.find(item => item.account?.login.toLowerCase() === owner)
    if (installation) break
    if (!result.nextPage) return 'installation-missing'
  }
  if (!installation || !Number.isSafeInteger(installation.id)) return undefined
  if (installation.suspended_at) return 'installation-suspended'

  for (let page = 1; page <= 5; page++) {
    const result = await requestGitHub<{ repositories: { full_name: string }[] }>(
      `/user/installations/${installation.id}/repositories`, token, { per_page: '100', page: String(page) },
    )
    if (!result.data) return result.ssoRequired ? 'organization-policy' : undefined
    if (result.data.repositories.some(item => item.full_name.toLowerCase() === fullName)) return undefined
    if (!result.nextPage) return 'repository-missing'
  }
}

async function readBranches(repo: RepositoryRef, token?: string) {
  const branches: string[] = []
  for (let page = 1; page <= 10; page++) {
    const result = await githubRequest(repo, '/branches', 100, token, { page: String(page) }).catch(() => undefined)
    if (!result?.data) return page === 1 ? null : branches
    branches.push(...result.data.map(branch => branch.name))
    if (!result.nextPage) break
  }
  return branches
}

async function fetchRepository(repo: RepositoryRef, token?: string, branch?: string, connected = false): Promise<GitHubRepository> {
  const empty: RepositorySections = { branches: null, commits: null, runs: null, contributors: null }
  let metadata = await githubRequest(repo, '', 0, token).catch(() => undefined)
  if (token && metadata && !metadata.limited && [401, 403, 404].includes(metadata.status)) {
    const publicMetadata = await githubRequest(repo, '', 0).catch(() => undefined)
    if (publicMetadata?.data) {
      metadata = publicMetadata
      token = undefined
    }
  }
  if (!metadata?.data) {
    const state = metadata?.limited ? 'rate-limited'
      : metadata && [401, 403, 404].includes(metadata.status) ? 'restricted' : 'unavailable'
    let accessIssue: GitHubRepository['accessIssue']
    if (state === 'restricted' && connected && token && metadata) {
      accessIssue = metadata.status === 401 ? 'reconnect'
        : metadata.ssoRequired ? 'organization-policy'
          : await diagnoseInstallation(repo, token).catch(() => undefined)
    }
    return { ...repo, ...empty, state, accessIssue }
  }

  const activeBranch = branch ?? metadata.data.default_branch
  const [branches, commits, runs, contributors] = await Promise.all([
    readBranches(repo, token),
    githubRequest(repo, '/commits', 15, token, activeBranch ? { sha: activeBranch } : undefined).catch(() => undefined),
    githubRequest(repo, '/actions/runs', 10, token, activeBranch ? { branch: activeBranch } : undefined).catch(() => undefined),
    githubRequest(repo, '/contributors', 30, token).catch(() => undefined),
  ])
  return {
    ...repo,
    state: 'ready',
    defaultBranch: metadata.data.default_branch,
    activeBranch,
    branches,
    commits: commits?.status === 409 ? [] : commits?.data?.map(({ sha, commit, author }) => ({
      sha,
      title: commit.message.split('\n')[0].slice(0, 300),
      author: author?.login ?? commit.author?.name ?? '',
      date: commit.author?.date ?? '',
    })) ?? null,
    runs: runs?.data?.workflow_runs.map(run => ({
      id: run.id,
      name: run.name,
      branch: run.head_branch,
      status: run.conclusion ?? run.status,
      date: run.created_at,
    })) ?? null,
    contributors: contributors?.status === 204 ? [] : contributors?.data
      ?.filter(item => typeof item.login === 'string').map(({ login, contributions }) => ({ login, contributions })) ?? null,
  }
}

export function readGitHubRepository(repo: RepositoryRef, useToken: boolean, accountToken?: string, branch?: string) {
  // A connected account's private results stay scoped to the current request.
  if (accountToken) return fetchRepository(repo, accountToken, branch, true)
  const token = useToken ? process.env.GITHUB_READ_TOKEN?.trim() : undefined
  const key = JSON.stringify([repo.owner.toLowerCase(), repo.name.toLowerCase(), Boolean(token), branch])
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.expires > now) return cached.request
  if (cache.size >= 128) {
    for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id)
    const oldest = cache.keys().next().value
    if (cache.size >= 128 && oldest) cache.delete(oldest)
  }
  const request = fetchRepository(repo, token, branch).catch((): GitHubRepository => ({
    ...repo, state: 'unavailable', branches: null, commits: null, runs: null, contributors: null,
  }))
  const entry = { request, expires: now + cacheTime }
  cache.set(key, entry)
  void request.then(result => {
    if (result.state === 'unavailable') entry.expires = Date.now() + 30_000
  })
  return request
}
