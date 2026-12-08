export const dnsZone = 'devcheck.ru'

export const dnsTypes = {
  A: 1, AAAA: 28, CNAME: 5, MX: 15, TXT: 16, SRV: 33, CAA: 257,
  NS: 2, SOA: 6, HTTPS: 65, SVCB: 64,
} as const

export type DnsType = keyof typeof dnsTypes

export interface DnsRecord {
  id: string
  name: string
  type: string
  value: string
  ttl: number | null
}

export type DnsDeleteResult =
  | { id: string; status: 'deleted' | 'absent' }
  | { id: string; status: 'failed'; error: string }

export interface DnsDeleteOutcome {
  results: DnsDeleteResult[]
  error?: string
}

export function isTimewebRecordId(id: string) {
  return /^timeweb:[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id.slice('timeweb:'.length)))
}

export function dnsRecordDomain(record: Pick<DnsRecord, 'type' | 'name'>) {
  return record.type === 'SRV' ? record.name.replace(/^_[^.]+\._[^.]+\./, '') : record.name
}

export type DnsCheckStatus = 'matched' | 'different' | 'missing' | 'unavailable' | 'unsupported'

export interface DnsCheck {
  status: DnsCheckStatus
  answers: string[]
  checkedAt: string
}

export interface DnsSnapshot {
  source: 'timeweb' | 'public'
  records: Array<DnsRecord & { check: DnsCheck }>
  notice: string | null
}

export function isDnsType(type: string): type is DnsType {
  return Object.hasOwn(dnsTypes, type)
}

export function normalizeName(value: string) {
  return value.toLowerCase().replace(/\.$/, '')
}

export function isZoneName(name: string) {
  return name.length <= 253 && (name === dnsZone || name.endsWith(`.${dnsZone}`))
    && name.split('.').every((label, index) =>
      /^[a-z0-9_-]{1,63}$/.test(label) || (index === 0 && label === '*'),
    )
}
