export const publicationDnsInterval = 60_000

export type PublicationPhase = 'preparing' | 'dns' | 'publishing' | 'https' | 'published' | 'error'

export interface PublicationStatus {
  phase: PublicationPhase
  startedAt: number
  nextCheckAt: number | null
  error: string | null
}

export function publicationIsActive(status: PublicationStatus | null | undefined) {
  return !!status && status.phase !== 'published' && status.phase !== 'error'
}
