import { backendJson, backendRequest } from '../backend/client.server'
import type { DiskStorage, Environment, Inventory } from '../../types/shared/inventory'

export const inventoryFreshnessMs = 20_000

type StorageByHost = Record<Environment, Record<string, DiskStorage | null>>

export async function invalidateInventory() {
  try {
    const response = await backendRequest('/internal/inventory/invalidate', {
      method: 'POST', signal: AbortSignal.timeout(2000),
    })
    await response.body?.cancel()
    if (!response.ok) throw new Error('Inventory cache unavailable')
  } catch (error) {
    console.warn('Inventory cache invalidation failed:', error)
  }
}

export function readInventory(allowStale = false) {
  return backendJson<Inventory>(`/internal/inventory?allowStale=${allowStale}`, undefined, 110_000)
}

export function readDashboardStorage() {
  return backendJson<StorageByHost>('/internal/storage', undefined, 110_000)
}
