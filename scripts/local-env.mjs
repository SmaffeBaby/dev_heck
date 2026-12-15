import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const project = 'dev-check'
const localEnv = '.env.local'
const example = parseEnv(readFileSync('.env.example', 'utf8'))
const original = existsSync(localEnv) ? readFileSync(localEnv, 'utf8') : ''
const local = parseEnv(original)

const status = parseEnv(execFileSync('supabase', ['status', '--output', 'env'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
}))

function containerEnv(service) {
  const name = `supabase_${service}_${project}`
  const [container] = JSON.parse(execFileSync('docker', ['inspect', name], { encoding: 'utf8' }))
  if (container.Config.Labels['com.supabase.cli.project'] !== project) {
    throw new Error(`Unexpected Supabase container: ${name}`)
  }
  return Object.fromEntries(container.Config.Env.map(entry => {
    const equals = entry.indexOf('=')
    return [entry.slice(0, equals), entry.slice(equals + 1)]
  }))
}

const database = containerEnv('db')
const storage = containerEnv('storage')
const analytics = containerEnv('analytics')
const publishableKey = status.PUBLISHABLE_KEY || status.ANON_KEY

if (!status.API_URL || !status.ANON_KEY || !status.SERVICE_ROLE_KEY || !publishableKey
  || !database.POSTGRES_PASSWORD || !database.JWT_SECRET) {
  throw new Error('Local Supabase credentials are missing. Run npm run supabase:start first.')
}

const defaults = {
  VITE_SUPABASE_URL: example.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey,
  DASHBOARD_USERNAME: example.DASHBOARD_USERNAME,
  DASHBOARD_PASSWORD: randomBytes(24).toString('base64url'),
}

let contents = original
for (const [name, fallback] of Object.entries(defaults)) {
  if (!local[name]) {
    contents = contents.replace(new RegExp(`^${name}=.*\\n?`, 'm'), '').trimEnd()
    contents = `${contents ? `${contents}\n` : ''}${name}=${fallback}\n`
  }
}
if (contents !== original) writeFileSync(localEnv, contents, { mode: 0o600 })

const metricsCredential = status.SECRET_KEY
  ? `SUPABASE_SECRET_KEY=${status.SECRET_KEY}`
  : `SUPABASE_SERVICE_ROLE_KEY=${status.SERVICE_ROLE_KEY}`
writeFileSync('.env.supabase-backend.local', `${metricsCredential}\n`, { mode: 0o600 })

const studio = {
  SUPABASE_PUBLIC_URL: status.API_URL,
  SUPABASE_ANON_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_KEY: status.SERVICE_ROLE_KEY,
  SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  POSTGRES_PASSWORD: database.POSTGRES_PASSWORD,
  AUTH_JWT_SECRET: database.JWT_SECRET,
  S3_PROTOCOL_ACCESS_KEY_ID: storage.S3_PROTOCOL_ACCESS_KEY_ID,
  S3_PROTOCOL_ACCESS_KEY_SECRET: storage.S3_PROTOCOL_ACCESS_KEY_SECRET,
  LOGFLARE_PRIVATE_ACCESS_TOKEN: analytics.LOGFLARE_PRIVATE_ACCESS_TOKEN,
}

writeFileSync('.env.supabase-studio.local', Object.entries(studio)
  .filter(([, value]) => value)
  .map(([name, value]) => `${name}=${value}\n`)
  .join(''), { mode: 0o600 })
writeFileSync('.env.supabase-meta.local', `PG_META_DB_PASSWORD=${database.POSTGRES_PASSWORD}\n`, { mode: 0o600 })
