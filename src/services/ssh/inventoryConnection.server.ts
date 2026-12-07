import { timingSafeEqual } from 'node:crypto'
import type { ConnectConfig } from 'ssh2'
import type { Environment } from '../../types/shared/inventory'

export function getInventoryConnection(id: Environment): ConnectConfig & { password: string } {
  const prefix = `INVENTORY_${id.toUpperCase()}_`
  const host = process.env.INVENTORY_HOST
  const port = Number(process.env[`${prefix}PORT`])
  const username = process.env[`${prefix}USER`]
  const password = process.env[`${prefix}PASSWORD`]
  const key = Buffer.from(process.env[`${prefix}HOST_KEY`] ?? '', 'base64')
  if (!host || !Number.isInteger(port) || port < 1 || port > 65_535 || !username || !password || !key.length) {
    throw new Error('Missing inventory SSH configuration')
  }

  return {
    host, port, username, password,
    readyTimeout: 8000,
    algorithms: { serverHostKey: ['ssh-ed25519'] },
    hostVerifier: (presented: Buffer) => presented.length === key.length && timingSafeEqual(presented, key),
  }
}
