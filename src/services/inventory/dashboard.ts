import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { readInventory } from './inventory.server'
import { readProjectWebsiteMetadata } from './projectWebsiteMetadata.server'
import { getCurrentUser } from '../auth/session'

export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await getCurrentUser()
  if (!user) throw redirect({ to: '/login' })
  return { user: { email: user.email }, inventory: await readInventory() }
})

export const getDashboardProjectMetadata = createServerFn({ method: 'GET' }).handler(async () => {
  if (!await getCurrentUser()) throw redirect({ to: '/login' })
  return readProjectWebsiteMetadata(await readInventory())
})
