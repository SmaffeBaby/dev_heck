import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { link, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const directory = process.env.GITHUB_APP_STORE ?? '.data/github'
const callbackPath = '/github/callback'

interface GitHubAppCredentials {
  clientId: string
  secret: string
  slug?: string
}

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

function missing(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

async function createPrivateFile(path: string, contents: string | Buffer) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = `${path}.${randomBytes(12).toString('hex')}.tmp`
  await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
  try {
    await link(temporary, path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  } finally {
    await unlink(temporary)
  }
}

export async function readGitHubStoreKey() {
  const path = join(directory, 'key')
  try {
    return await readFile(path)
  } catch (error) {
    if (!missing(error)) throw error
    await createPrivateFile(path, randomBytes(32))
    return readFile(path)
  }
}

function credentialPath(userId: string, origin: string) {
  const scope = createHash('sha256').update(JSON.stringify([userId, origin])).digest('hex')
  return join(directory, scope)
}

export async function saveGitHubApp(userId: string, origin: string, credentials: GitHubAppCredentials) {
  const path = credentialPath(userId, origin)
  const key = await readGitHubStoreKey()
  await createPrivateFile(path, sealGitHubPayload(key, path, credentials))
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
  const path = credentialPath(userId, origin)
  try {
    const encrypted = await readFile(path, 'utf8')
    const key = await readGitHubStoreKey()
    return { ...openGitHubPayload<GitHubAppCredentials>(key, path, encrypted), callback }
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}
