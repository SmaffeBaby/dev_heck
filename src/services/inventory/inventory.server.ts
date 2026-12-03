import { timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { Client } from 'ssh2'
import { readCertificates } from './certificates.server'
import type { Environment, Host, Inventory } from '../../types/shared/inventory'

const environments = [
  { id: 'dev', label: 'Dev-projects', hostname: 'dev-ubuntu-01' },
  { id: 'crm', label: 'CRM', hostname: 'magnat-linux' },
] as const
const CACHE_MS = 20_000
const MAX_OUTPUT = 1024 * 1024

let cache: Inventory | undefined
let pending: Promise<Inventory> | undefined

function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\"'\"'")}'`
}

function runCollector(id: Environment, script: string): Promise<Omit<Host, 'id' | 'label'>> {
  const prefix = `INVENTORY_${id.toUpperCase()}_`
  const host = process.env.INVENTORY_HOST
  const port = Number(process.env[`${prefix}PORT`])
  const username = process.env[`${prefix}USER`]
  const password = process.env[`${prefix}PASSWORD`]
  const key = Buffer.from(process.env[`${prefix}HOST_KEY`] ?? '', 'base64')
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535 || !username || !password || !key.length) {
    return Promise.reject(new Error('Missing inventory configuration'))
  }

  return new Promise((resolve, reject) => {
    const client = new Client()
    const timer = setTimeout(() => fail(), 42_000)
    let output = ''

    function close() {
      clearTimeout(timer)
      client.end()
    }

    function fail() {
      close()
      reject(new Error('Inventory unavailable'))
    }

    client.once('error', fail).once('close', fail).once('ready', () => {
      client.exec(`timeout 38s python3 -c ${shellQuote(script)} ${id}`, (error, stream) => {
        if (error) return fail()
        stream.on('data', (chunk: Buffer) => {
          output += chunk.toString('utf8')
          if (output.length > MAX_OUTPUT) fail()
        })
        stream.stderr.resume()
        stream.once('error', fail).once('close', (code: number) => {
          if (code !== 0) return fail()
          try {
            resolve(JSON.parse(output))
            close()
          } catch {
            fail()
          }
        })
        stream.end(`${password}\n`)
      })
    }).connect({
      host, port, username, password,
      readyTimeout: 8_000,
      algorithms: { serverHostKey: ['ssh-ed25519'] },
      hostVerifier: (presented: Buffer) => presented.length === key.length && timingSafeEqual(presented, key),
    })
  })
}

async function collectInventory(): Promise<Inventory> {
  const source = await readFile('scripts/server-inventory.py', 'utf8')
  const hostChecks = environments.map(async (environment): Promise<Host> => {
    try {
      const metrics = await runCollector(environment.id, source)
      return { ...environment, ...metrics }
    } catch {
      return { ...environment, available: false, disks: [], memory: null, cpuPercent: null, projects: [] }
    }
  })
  const [hosts, certificates] = await Promise.all([Promise.all(hostChecks), readCertificates()])
  return { updatedAt: new Date().toISOString(), hosts, certificates }
}

export function readInventory() {
  if (cache && Date.now() - Date.parse(cache.updatedAt) < CACHE_MS) return Promise.resolve(cache)
  if (pending) return pending
  pending = collectInventory().then(snapshot => {
    cache = snapshot
    return snapshot
  }).finally(() => { pending = undefined })
  return pending
}
