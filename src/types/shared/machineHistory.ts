import type { Environment } from './inventory'

export interface MachineSample {
  id: Environment
  time: number
  cpuPercent: number | null
  ramPercent: number | null
  containerLoad?: Record<ContainerLoadGroup, { cpuPercent: number | null; ramPercent: number | null }>
}

export type ContainerLoadGroup = 'all' | 'supabase' | 'other'

export interface ContainerLoadSample {
  cpuPercent: number | null
  ramBytes: number | null
  supabase: boolean
}

export interface ProjectLoadSample {
  time: number
  cpuPercent: number | null
  ramBytes: number | null
  containers?: Record<string, ContainerLoadSample> | null
}

export const machineSampleInterval = 60_000
export const machineHistoryWindow = 24 * 60 * 60_000
