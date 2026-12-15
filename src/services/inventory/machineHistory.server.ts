import type { MachineSample } from '../../types/shared/machineHistory'
import { backendJson } from '../backend/client.server'

export function readMachineHistory() {
  return backendJson<MachineSample[]>('/internal/history')
}
