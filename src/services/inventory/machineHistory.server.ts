import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { machineHistoryWindow, machineSampleInterval, type MachineSample } from '../../types/shared/machineHistory'
import type { Environment, Host } from '../../types/shared/inventory'
import { runRemotePython } from '../ssh/runRemotePython.server'

const historyFile = process.env.MACHINE_HISTORY_FILE ?? '.data/machine-history.json'
const hostIds = ['dev', 'crm'] as const
const maxSamples = (Math.ceil(machineHistoryWindow / machineSampleInterval) + 1) * hostIds.length

export async function readMachineHistory(now = Date.now()): Promise<MachineSample[]> {
  try {
    const samples: MachineSample[] = JSON.parse(await readFile(historyFile, 'utf8'))
    return samples.filter(sample => sample.time >= now - machineHistoryWindow).slice(-maxSamples)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function sampleMachine(id: Environment, time: number): Promise<MachineSample> {
  try {
    const { code, output } = await runRemotePython(id, 'machine-metrics.py', [], { timeout: 5 })
    if (code === 0) {
      const { memory, cpuPercent }: Pick<Host, 'memory' | 'cpuPercent'> = JSON.parse(output)
      const ramPercent = memory && memory.totalBytes > 0
        ? Math.max(0, Math.min(100, 100 * memory.usedBytes / memory.totalBytes))
        : null
      return { id, time, cpuPercent, ramPercent }
    }
  } catch {
    // An unreachable host creates a gap in its series.
  }
  return { id, time, cpuPercent: null, ramPercent: null }
}

export function startMachineHistory() {
  let pending: Promise<void> | undefined

  async function collect() {
    const time = Date.now()
    const last = (await readMachineHistory(time)).at(-1)
    if (last && time - last.time < machineSampleInterval * 0.9) return

    const samples = await Promise.all(hostIds.map(id => sampleMachine(id, time)))
    const history = await readMachineHistory(time)
    const latest = history.at(-1)
    if (latest && time - latest.time < machineSampleInterval * 0.9) return

    // Vite reloads can briefly leave two collectors writing in the same process.
    const temp = `${historyFile}.${randomUUID()}.tmp`
    await mkdir(dirname(historyFile), { recursive: true })
    try {
      await writeFile(temp, JSON.stringify([...history, ...samples].slice(-maxSamples)), { mode: 0o600, flag: 'wx' })
      await rename(temp, historyFile)
    } finally {
      await rm(temp, { force: true })
    }
  }

  function tick() {
    pending ??= collect()
      .catch(error => console.error('Machine history collection failed:', error))
      .finally(() => { pending = undefined })
  }

  const timer = setInterval(tick, machineSampleInterval)
  timer.unref()
  tick()
  return async () => {
    clearInterval(timer)
    await pending
  }
}
