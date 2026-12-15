import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { backendJson } from '../backend/client.server'

const callbackPath = '/github/callback'

interface GitHubAppCredentials {
  clientId: string
  secret: string
  slug?: string
}

export interface GitHubAccountRecord {
  login: string
  token?: string
  expiresAt?: number
  refreshToken?: string
  refreshExpiresAt?: number
  retryAt?: number
}

const accountOperations = new Map<string, Promise<unknown>>()

export function acceptsGitHubOrigin(origin: string) {
  const url = new URL(origin)
  return url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
}

export function sealGitHubPayload(key: Buffer, context: string, value: object) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce).setAAD(Buffer.from(context))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64url')
}

export function openGitHubPayload<T>(key: Buffer, context: string, value: string): T {
  const data = Buffer.from(value, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
  decipher.setAAD(Buffer.from(context)).setAuthTag(data.subarray(12, 28))
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString())
}

export async function readGitHubStoreKey() {
  const key = await backendJson<string>('/internal/github-store/key')
  return Buffer.from(key, 'base64url')
}

export async function saveGitHubApp(userId: string, origin: string, credentials: GitHubAppCredentials) {
  await backendJson<null>('/internal/github-store/write', { userId, origin, value: credentials })
}

export async function withGitHubAccount<T>(
  userId: string, origin: string, clientId: string,
  run: (account: GitHubAccountRecord | null | undefined, save: (account: GitHubAccountRecord | null) => Promise<void>) => Promise<T>,
) {
  const scope = { userId, origin, clientId }
  const key = JSON.stringify(scope)
  const pending = (accountOperations.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const stored = await backendJson<{ exists: boolean; value?: GitHubAccountRecord | null }>('/internal/github-store/read', scope)
    return run(stored.exists ? stored.value : undefined, async value => {
      await backendJson<null>('/internal/github-store/write', { ...scope, value })
    })
  })
  accountOperations.set(key, pending)
  try {
    return await pending
  } finally {
    if (accountOperations.get(key) === pending) accountOperations.delete(key)
  }
}

export async function githubAppConfiguration(userId: string, origin: string) {
  if (!acceptsGitHubOrigin(origin)) return null
  const callback = new URL(callbackPath, origin)
  const clientId = process.env.GITHUB_APP_CLIENT_ID?.trim()
  const secret = process.env.GITHUB_APP_CLIENT_SECRET?.trim()
  const environmentCallback = URL.parse(process.env.GITHUB_APP_CALLBACK_URL ?? '')
  if (clientId && secret && environmentCallback?.href === callback.href) {
    return { clientId, secret, callback, slug: process.env.GITHUB_APP_SLUG?.trim() }
  }
  const stored = await backendJson<{ exists: boolean; value?: GitHubAppCredentials }>(
    '/internal/github-store/read', { userId, origin },
  )
  return stored.exists && stored.value ? { ...stored.value, callback } : null
}
