import { magnitude } from './formatNumbers'

const byteUnits = ['Б', 'КиБ', 'МиБ', 'ГиБ', 'ТиБ']

export function bytes(value: number | null) {
  if (value === null) return '—'
  if (value === 0) return '0 Б'
  const power = Math.min(Math.floor(Math.log(value) / Math.log(1024)), byteUnits.length - 1)
  return `${magnitude.format(value / 1024 ** power)} ${byteUnits[power]}`
}
