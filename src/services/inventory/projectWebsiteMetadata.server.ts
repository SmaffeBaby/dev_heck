import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import type { Inventory } from '../../types/shared/inventory'
import { backendJson } from '../backend/client.server'

export interface ProjectWebsiteMetadata {
  favicon: string
  description?: string
}

export async function readProjectWebsiteMetadata(inventory: Inventory) {
  const sites = new Set<string>()
  for (const host of inventory.hosts) {
    for (const project of host.projects) {
      const website = projectWebsite(host.id, project, inventory.certificates)
      if (website?.label === 'Сайт') sites.add(website.url)
    }
  }
  return backendJson<Record<string, ProjectWebsiteMetadata>>('/internal/websites/metadata', [...sites], 180_000)
}
