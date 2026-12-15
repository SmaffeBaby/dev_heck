import type { Environment } from './inventory'

export interface MachineSample {
  id: Environment
  time: number
  cpuPercent: number | null
  ramPercent: number | null
}

export interface ProjectLoadSample {
  time: number
  cpuPercent: number | null
  ramBytes: number | null
}

export const machineSampleInterval = 60_000
export const machineHistoryWindow = 24 * 60 * 60_000
