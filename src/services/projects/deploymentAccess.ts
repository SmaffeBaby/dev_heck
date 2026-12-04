import { createHash } from 'node:crypto'
import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCurrentUser } from '../auth/session'
import { parseDeploymentSsh, type DeploymentAccess } from '../../utils/Project/deploymentPrompt'

export const getDeploymentAccess = createServerFn({ method: 'GET' }).handler(async (): Promise<DeploymentAccess> => {
  if (!await getCurrentUser()) throw redirect({ to: '/login' })

  const access: DeploymentAccess = {}
  for (const environment of ['dev', 'crm'] as const) {
    const prefix = `INVENTORY_${environment.toUpperCase()}_`
    const ssh = parseDeploymentSsh(
      process.env.INVENTORY_HOST ?? '',
      process.env[`${prefix}PORT`] ?? '',
      process.env[`${prefix}USER`] ?? '',
    )
    if (!ssh) continue
    const key = Buffer.from(process.env[`${prefix}HOST_KEY`] ?? '', 'base64')
    if (key.length) ssh.fingerprint = `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/, '')}`
    access[environment] = ssh
  }
  return access
})
