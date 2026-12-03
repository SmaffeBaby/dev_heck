import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCurrentUser } from '../auth/session'
import { readTrash } from './trash.server'
import { readInventory } from '../inventory/inventory.server'
import { projectNavigation } from '../../utils/shared/projectNavigation'

export const getTrash = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await getCurrentUser()
  if (!user) throw redirect({ to: '/login' })
  const [entries, inventory] = await Promise.all([readTrash(), readInventory()])
  return { email: user.email, entries, projects: projectNavigation(inventory.hosts) }
})
