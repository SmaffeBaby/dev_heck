import { githubRequest as fetchGitHub } from '../backend/client.server'
import { randomBytes } from 'node:crypto'
import { deleteCookie, getCookie, getRequestUrl, setCookie, setResponseHeader } from '@tanstack/react-start/server'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import { acceptsGitHubOrigin, githubAppConfiguration, openGitHubPayload, readGitHubStoreKey, saveGitHubApp, sealGitHubPayload } from './githubAppStore.server'
import { getCurrentUser } from './session'

const setupCookie = 'dev-check-github-setup'
const setupLifetime = 20 * 60

interface Registration {
  userId: string
  origin: string
  state: string
  expires: number
}

function escapeAttribute(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

export async function startGitHubAppSetup(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)
  const user = await getCurrentUser()
  if (!user) return sessionRedirect('/login')
  const { origin, protocol } = getRequestUrl()
  if (!acceptsGitHubOrigin(origin)) return sessionRedirect('/account?github=unconfigured')
  try {
    if (await githubAppConfiguration(user.id, origin)) return sessionRedirect('/account')
    const state = randomBytes(32).toString('base64url')
    const key = await readGitHubStoreKey()
    const registration: Registration = { userId: user.id, origin, state, expires: Date.now() + setupLifetime * 1000 }
    setCookie(setupCookie, sealGitHubPayload(key, setupCookie, registration), {
      httpOnly: true, sameSite: 'lax', secure: protocol === 'https:', path: '/github/setup', maxAge: setupLifetime,
    })
    const manifest = {
      name: `dev-check-${randomBytes(6).toString('hex')}`,
      url: origin,
      redirect_url: `${origin}/github/setup`,
      callback_urls: [`${origin}/github/callback`],
      hook_attributes: { url: origin, active: false },
      public: true,
      default_permissions: { contents: 'read', actions: 'read', metadata: 'read' },
      default_events: [],
    }
    const nonce = randomBytes(18).toString('base64url')
    const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Настройка GitHub</title>
      <form method="post" action="https://github.com/settings/apps/new?state=${state}">
        <input type="hidden" name="manifest" value="${escapeAttribute(JSON.stringify(manifest))}">
        <button type="submit">Продолжить на GitHub</button>
      </form><script nonce="${nonce}">document.forms[0].submit()</script></html>`
    return new Response(html, { headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self' https://github.com; base-uri 'none'; frame-ancestors 'none'`,
    } })
  } catch {
    return sessionRedirect('/account?github=setup-failed')
  }
}

export async function finishGitHubAppSetup(request: Request) {
  setResponseHeader('Referrer-Policy', 'no-referrer')
  const user = await getCurrentUser()
  if (!user) return sessionRedirect('/login')
  const { origin, protocol } = getRequestUrl()
  const params = new URL(request.url).searchParams
  const cookie = getCookie(setupCookie)
  const code = params.get('code')
  if (!cookie || cookie.length > 2048 || !code || !/^[a-z\d_-]{1,256}$/i.test(code)) {
    return sessionRedirect('/account?github=setup-failed')
  }
  try {
    const key = await readGitHubStoreKey()
    const registration = openGitHubPayload<Registration>(key, setupCookie, cookie)
    if (registration.userId !== user.id || registration.origin !== origin || registration.expires <= Date.now()
        || registration.state !== params.get('state')) {
      return sessionRedirect('/account?github=setup-failed')
    }
    deleteCookie(setupCookie, { path: '/github/setup', secure: protocol === 'https:' })
    if (await githubAppConfiguration(user.id, origin)) return sessionRedirect('/account')

    const response = await fetchGitHub(`https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`, {
      method: 'POST',
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dev-check' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return sessionRedirect('/account?github=setup-failed')
    const { client_id: clientId, client_secret: secret, slug, permissions } = await response.json()
    if (typeof clientId !== 'string' || !clientId || typeof secret !== 'string' || !secret
        || typeof slug !== 'string' || !/^[a-z\d][a-z\d-]*$/i.test(slug)
        || permissions?.contents !== 'read' || permissions?.actions !== 'read'
        || Object.values(permissions).some(access => access !== 'read')) {
      return sessionRedirect('/account?github=setup-failed')
    }
    await saveGitHubApp(user.id, origin, { clientId, secret, slug })
    return sessionRedirect('/account?github=registered')
  } catch {
    return sessionRedirect('/account?github=setup-failed')
  }
}
