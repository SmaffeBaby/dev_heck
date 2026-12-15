import { githubRequest as fetchGitHub } from '../backend/client.server'
import type { GitHubAccountRecord } from './githubAppStore.server'

const refreshWindow = 60_000
const retryDelay = 60_000

interface TokenResponse {
  access_token?: unknown
  expires_in?: unknown
  refresh_token?: unknown
  refresh_token_expires_in?: unknown
  error?: unknown
}

function validToken(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]{20,1024}$/.test(value)
}

function expiration(value: unknown, now: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) return undefined
  const expiresAt = now + value * 1000
  return Number.isSafeInteger(expiresAt) ? expiresAt : undefined
}

export async function exchangeGitHubTokens(parameters: Record<string, string>) {
  const response = await fetchGitHub('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams(parameters),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  const body: TokenResponse = await response.json()
  return { ok: response.ok, body }
}

export function readGitHubTokens(body: TokenResponse, now = Date.now()) {
  if (!validToken(body.access_token)) return null
  const expiresAt = expiration(body.expires_in, now)
  const refreshExpiresAt = expiration(body.refresh_token_expires_in, now)
  const refreshToken = validToken(body.refresh_token) ? body.refresh_token : undefined
  if (body.expires_in !== undefined && !expiresAt) return null
  return { token: body.access_token, expiresAt, refreshToken, refreshExpiresAt }
}

export async function refreshGitHubAccount(
  account: GitHubAccountRecord, clientId: string, secret: string, save: (account: GitHubAccountRecord) => Promise<void>,
): Promise<GitHubAccountRecord> {
  const now = Date.now()
  const { login, token, expiresAt, refreshToken, refreshExpiresAt, retryAt } = account
  if (!token || expiresAt === undefined || expiresAt > now + refreshWindow || (retryAt ?? 0) > now) return account
  const disconnected = { login }
  if (!refreshToken || (refreshExpiresAt !== undefined && refreshExpiresAt <= now)) {
    if (expiresAt > now) return account
    await save(disconnected)
    return disconnected
  }

  let next: GitHubAccountRecord = { ...account, retryAt: now + retryDelay }
  try {
    const { ok, body } = await exchangeGitHubTokens({
      client_id: clientId,
      client_secret: secret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    })
    const tokens = ok ? readGitHubTokens(body) : null
    if (tokens?.refreshToken) {
      next = { login, ...tokens }
    } else if (body.error === 'bad_refresh_token' || body.error === 'invalid_grant') {
      next = expiresAt > now ? { login, token, expiresAt } : disconnected
    }
  } catch {
    // Keep the stored refresh token when GitHub is temporarily unavailable.
  }
  await save(next)
  return next
}

export function usableGitHubToken(account: GitHubAccountRecord | null) {
  if (account?.token && (account.expiresAt === undefined || account.expiresAt > Date.now())) return account.token
}
