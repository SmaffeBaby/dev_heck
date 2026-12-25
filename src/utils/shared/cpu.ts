import type { Host } from '../../types/shared/inventory'

const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function cpuUsage(cores: number, percent: number | null) {
  const load = percent === null ? null : percent * cores / 100
  const used = load === null ? '—' : load > 0 && load < 0.005 ? '< 0,01' : decimal.format(load)
  return `Занято ${used} из ${cores} vCPU`
}

export function cpuFrequency(info: Host['cpuInfo']) {
  return info?.frequencyMHz ? `${decimal.format(info.frequencyMHz / 1000)} ГГц` : 'частота недоступна'
}

export function cpuDetails(info: Host['cpuInfo'], percent: number | null) {
  return info?.cores ? `${cpuUsage(info.cores, percent)} · ${cpuFrequency(info)}` : ''
}
