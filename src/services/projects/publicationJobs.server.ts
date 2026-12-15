import { backendJson } from '../backend/client.server'
import type { PublicationStatus } from '../../types/shared/publication'

export function publicationStatus(name: string) {
  return backendJson<PublicationStatus | null>(`/internal/publications/${encodeURIComponent(name)}`)
}

export function enqueuePublication(name: string) {
  return backendJson<PublicationStatus | null>(`/internal/publications/${encodeURIComponent(name)}`, {})
}
