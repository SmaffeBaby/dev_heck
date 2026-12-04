import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { deleteCookie, getCookie, getRequestProtocol, getRequestUrl, setCookie, setResponseHeader } from '@tanstack/react-start/server'
import type { GitHubConnectionMessage } from '../../utils/shared/githubConnection'
import { isProjectName } from '../../utils/shared/projectName'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import { acceptsGitHubOrigin, githubAppConfiguration, openGitHubPayload, sealGitHubPayload } from './githubAppStore.server'
import { getCurrentUser } from './session'

const accountCookie = 'dev-check-github'
const pendingCookie = 'dev-check-github-pending'
const authorizationLifetime = 600
const accountLifetime = 8 * 60 * 60

interface PendingAuthorization {
  userId: string
  state: string
  verifier: string
  returnPath?: string
  projectPath?: string
  expiresAt: number
}

interface ConnectedAccount {
  userId: string
  login: string
  token: string
  expiresAt: number
}

async function configuration(userId: string) {
  const app = await githubAppConfiguration(userId, getRequestUrl().origin)
  if (!app) return null
  return { ...app, key: createHash('sha256').update('dev-check/github/cookie\0').update(app.secret).digest() }
}

function unseal<T extends PendingAuthorization | ConnectedAccount>(name: string, key: Buffer, userId: string): T | null {
  const cookie = getCookie(name)
  if (!cookie || cookie.length > 4096) return null
  try {
    const result = openGitHubPayload<T>(key, name, cookie)
    if (result.userId === userId && result.expiresAt > Date.now()) return result
  } catch {
    // Invalid cookies are treated as an absent connection.
  }
  return null
}

function cookieOptions(path: string) {
  return { path, httpOnly: true, sameSite: 'lax' as const, secure: getRequestProtocol() === 'https' }
}

export function clearGitHubCookies() {
  deleteCookie(accountCookie, cookieOptions('/'))
  deleteCookie(pendingCookie, cookieOptions('/github'))
  deleteCookie('dev-check-github-setup', cookieOptions('/github/setup'))
}

export async function getGitHubConnection(userId: string) {
  const config = await configuration(userId)
  const slug = config?.slug
  const installationUrl = slug && /^[a-z\d][a-z\d-]*$/i.test(slug)
    ? `https://github.com/apps/${slug}/installations/new` : undefined
  return {
    enabled: config !== null,
    canSetUp: config === null && acceptsGitHubOrigin(getRequestUrl().origin),
    installationUrl,
    account: config ? unseal<ConnectedAccount>(accountCookie, config.key, userId) : null,
  }
}

function formReturnPath(form: FormData) {
  if (form.get('returnTo') === 'account') return '/account'
  const environment = form.get('environment')
  const project = form.get('project')
  if ((environment === 'dev' && isProjectName(project)) || (environment === 'crm' && project === 'magnat')) {
    return `/projects/${environment}/${project}?tab=git`
  }
  return null
}

function redirectAfterGitHub(path: string, message: GitHubConnectionMessage) {
  const separator = path.includes('?') ? '&' : '?'
  return sessionRedirect(`${path}${separator}github=${message}`)
}

export async function handleGitHubAccount(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  const user = await getCurrentUser()
  if (!user) return sessionRedirect('/login')
  const form = await request.formData().catch(() => null)
  const returnPath = form && formReturnPath(form)
  if (!form || !returnPath) return sessionError('Проект не найден.', 404)
  if (form.get('intent') === 'disconnect') {
    clearGitHubCookies()
    return sessionRedirect(returnPath)
  }
  if (form.get('intent') !== 'connect') return sessionError('Неизвестное действие.', 400)
  const config = await configuration(user.id)
  if (!config || config.callback.origin !== getRequestUrl().origin) {
    return redirectAfterGitHub(returnPath, 'unconfigured')
  }

  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const pending = { state, verifier, userId: user.id, returnPath, expiresAt: Date.now() + authorizationLifetime * 1000 }
  setCookie(pendingCookie, sealGitHubPayload(config.key, pendingCookie, pending), {
    ...cookieOptions('/github'), maxAge: authorizationLifetime,
  })
  const github = new URL('https://github.com/login/oauth/authorize')
  github.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callback.href,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    allow_signup: 'false',
    prompt: 'select_account',
  }).toString()
  return sessionRedirect(github.href)
}

export async function handleGitHubCallback(request: Request) {
  setResponseHeader('Referrer-Policy', 'no-referrer')
  const user = await getCurrentUser()
  if (!user) return sessionRedirect('/login')
  const config = await configuration(user.id)
  const pending = config && unseal<PendingAuthorization>(pendingCookie, config.key, user.id)
  const params = new URL(request.url).searchParams
  const state = params.get('state')
  if (!config || !pending || config.callback.origin !== getRequestUrl().origin
      || !state || !/^[\w-]{43}$/.test(state)
      || !timingSafeEqual(Buffer.from(state), Buffer.from(pending.state))) {
    return sessionError('Срок запроса GitHub истёк или запрос недействителен. Начните подключение заново.', 400)
  }
  const returnPath = pending.returnPath ?? pending.projectPath ?? '/account'
  deleteCookie(pendingCookie, cookieOptions('/github'))
  if (params.get('error') === 'access_denied') return redirectAfterGitHub(returnPath, 'cancelled')

  const code = params.get('code')
  if (!code || code.length > 512) return redirectAfterGitHub(returnPath, 'failed')
  try {
    const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.secret,
        code,
        redirect_uri: config.callback.href,
        code_verifier: pending.verifier,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    const body = await tokenResponse.json()
    const token = body.access_token
    if (!tokenResponse.ok || typeof token !== 'string' || !/^[!-~]{20,1024}$/.test(token)) {
      return redirectAfterGitHub(returnPath, 'failed')
    }
    const profileResponse = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'dev-check' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    const { login } = await profileResponse.json()
    if (!profileResponse.ok || typeof login !== 'string' || !/^[a-z\d][a-z\d-]{0,38}$/i.test(login)) throw new Error()
    const expiresIn = Number.isSafeInteger(body.expires_in) && body.expires_in > 0
      ? Math.min(body.expires_in, accountLifetime) : accountLifetime
    const account = { userId: user.id, login, token, expiresAt: Date.now() + expiresIn * 1000 }
    setCookie(accountCookie, sealGitHubPayload(config.key, accountCookie, account), { ...cookieOptions('/'), maxAge: expiresIn })
    return sessionRedirect(returnPath)
  } catch {
    return redirectAfterGitHub(returnPath, 'failed')
  }
}
