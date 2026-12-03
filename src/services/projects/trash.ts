import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getCurrentUser } from '../auth/session'
import { readTrash } from './trash.server'
import { readPublicationPorts } from './publicationPorts.server'
import { readInventory } from '../inventory/inventory.server'
import { projectNavigation } from '../../utils/shared/projectNavigation'

export const getTrash = createServerFn({ method: 'GET' }).handler(async () => {
  const user = await getCurrentUser()
  if (!user) throw redirect({ to: '/login' })
  const [entries, inventory, ports] = await Promise.all([readTrash(), readInventory(), readPublicationPorts('routes')])
  const dev = inventory.hosts.find(host => host.id === 'dev')
  const liveNames = new Set(dev?.projects.map(project => project.name))
  const withoutConflicts = entries?.map(entry => ({
    ...entry,
    publicationPort: dev?.available && !liveNames.has(entry.name) && entries.filter(item => item.name === entry.name).length === 1
      ? ports?.get(entry.name)
      : undefined,
  }))
  return { email: user.email, entries: withoutConflicts ?? null, projects: projectNavigation(inventory.hosts) }
})
