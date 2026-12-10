import type { Service } from './inventory'

export type ContainerAction = 'start' | 'stop' | 'rebuild'
export type ContainerScope = 'all' | 'selected'

export interface ContainerTarget {
  id: string
  name: string
}

export interface ProjectContainer extends ContainerTarget {
  image: string
  state: string
  rebuildable: boolean
  ports?: Service['ports']
  startedAt?: string | null
  composeProject?: string | null
  cpuPercent?: number | null
  commands?: Partial<Record<ContainerAction, string>>
  composeReplicas?: number | null
}

export type ContainerProgressEvent =
  | { type: 'discovering' }
  | { type: 'checkingPublication' }
  | { type: 'plan'; containers: ContainerTarget[] }
  | ({ type: 'working' | 'verifying' } & ContainerTarget)
  | ({ type: 'result'; outcome: 'done' | 'skipped' | 'failed'; state: string | null; error?: string } & ContainerTarget)
  | { type: 'complete'; done: number; skipped: number; failed: number }
  | { type: 'error'; error: string }
