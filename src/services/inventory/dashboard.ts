import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { inventoryFreshnessMs, readDashboardStorage, readInventory } from './inventory.server'
import { readProjectWebsiteMetadata } from './projectWebsiteMetadata.server'
import { getCurrentUser } from '../auth/session'

export const getDashboard = createServerFn({ method: 'GET' })
  .validator((input: { fresh?: boolean } | undefined) => input?.fresh === true)
  .handler(async ({ data: fresh }) => {
    const user = await getCurrentUser()
    if (!user) throw redirect({ to: '/login' })
    const inventory = await readInventory(!fresh)
    return {
      user: { email: user.email },
      inventory,
      updating: Date.now() - Date.parse(inventory.updatedAt) >= inventoryFreshnessMs,
    }
  })

export const getDashboardProjectMetadata = createServerFn({ method: 'GET' }).handler(async () => {
  if (!await getCurrentUser()) throw redirect({ to: '/login' })
  return readProjectWebsiteMetadata(await readInventory(true))
})

export const getDashboardStorage = createServerFn({ method: 'GET' }).handler(async () => {
  if (!await getCurrentUser()) throw redirect({ to: '/login' })
  return readDashboardStorage()
})
