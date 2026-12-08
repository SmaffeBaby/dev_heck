import { dnsZone, isZoneName, normalizeName } from '../../types/shared/dns'

export const recordTabs = ['A', 'AAAA', 'TXT', 'SRV', 'CNAME', 'MX', 'CAA', 'HTTPS', 'SVCB'] as const
export type NewRecordType = typeof recordTabs[number]
export const maxTtl = 2_147_483_647

export type NewRecordFields = Record<string, string>

export function isNewRecordType(value: string): value is NewRecordType {
  return recordTabs.some(type => type === value)
}

export function usesZoneImport(type: NewRecordType, weight: string | undefined) {
  return type === 'CAA' || type === 'HTTPS' || type === 'SVCB' || (type === 'SRV' && Number(weight) > 0)
}

function validateHost(input: string, allowRoot = false) {
  const name = normalizeName(input)
  if (allowRoot && input === '.') return '.'
  if (name.length > 253 || !name.split('.').every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
  ) || !/[a-z]/.test(name.split('.').at(-1) ?? '')) {
    throw new Error('Введите корректное доменное имя для целевого хоста.')
  }
  return name
}

function unsigned(input: string, max: number, label: string) {
  const value = Number(input)
  if (!/^\d+$/.test(input) || !Number.isSafeInteger(value) || value > max) {
    throw new Error(`${label} должен быть целым числом от 0 до ${max}.`)
  }
  return value
}

function isIpv4(value: string) {
  const octets = value.split('.')
  return octets.length === 4 && octets.every(octet => /^(?:0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255)
}

function isIpv6(value: string) {
  if (!value.includes(':') || !/^[0-9a-f:.]+$/i.test(value)) return false
  return URL.canParse(`http://[${value}]/`)
}

type ApiRecord =
  | { version: 1; host: typeof dnsZone; body: { type: 'A' | 'AAAA' | 'TXT' | 'CNAME' | 'MX'; ttl: number; subdomain?: string; value: string; priority?: number } }
  | { version: 2; host: string; body: { type: 'SRV'; ttl: number; service: string; protocol: string; priority: number; port: number; host: string } }

export type PreparedDnsRecord =
  | { mode: 'api'; type: NewRecordType; domain: string; request: ApiRecord }
  | { mode: 'zone'; type: NewRecordType; domain: string; text: string }

export function prepareDnsRecord(fields: NewRecordFields): PreparedDnsRecord {
  const type = fields.type
  if (!isNewRecordType(type)) throw new Error('Выберите тип DNS-записи.')
  const enteredName = fields.domain.trim()
  const name = normalizeName(enteredName)
  const domain = !enteredName || name === '@' ? dnsZone
    : isZoneName(name) || enteredName.endsWith('.') ? name : `${name}.${dnsZone}`
  if (!isZoneName(domain)) throw new Error(`Укажите имя в зоне ${dnsZone}.`)
  const ttl = unsigned(fields.ttl.trim(), maxTtl, 'TTL')
  const field = (key: string) => (fields[key] ?? '').trim()

  if (type === 'SRV') {
    const service = `_${field('service').replace(/^_/, '').toLowerCase()}`
    const protocol = field('protocol')
    if (!/^_[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/.test(service) || !['_TCP', '_UDP'].includes(protocol)) {
      throw new Error('Укажите службу SRV и выберите протокол.')
    }
    const owner = `${service}.${protocol.toLowerCase()}.${domain}`
    if (!isZoneName(owner)) throw new Error('Сократите имя хоста для SRV-записи.')
    const priority = unsigned(field('priority'), 65535, 'Приоритет')
    const weight = unsigned(field('weight'), 65535, 'Вес')
    const port = unsigned(field('port'), 65535, 'Порт')
    const host = validateHost(field('value'), true)
    if (weight !== 0 || host === '.') {
      const target = host === '.' ? host : `${host}.`
      return { mode: 'zone', type, domain, text: `${owner}. ${ttl} IN SRV ${priority} ${weight} ${port} ${target}\n` }
    }
    return { mode: 'api', type, domain, request: {
      version: 2, host: domain, body: { type, ttl, service, protocol, priority, port, host },
    } }
  }

  if (type === 'CAA') {
    const flags = field('flags')
    const tag = field('tag')
    const value = field('value')
    if (!['0', '128'].includes(flags) || !['issue', 'issuewild', 'iodef'].includes(tag)
      || !value || /[\u0000-\u001f\u007f]/.test(value)) {
      throw new Error('Укажите флаг, тег и однострочное значение CAA.')
    }
    const quoted = '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"'
    return { mode: 'zone', type, domain, text: `${domain}. ${ttl} IN CAA ${flags} ${tag} ${quoted}\n` }
  }

  if (type === 'HTTPS' || type === 'SVCB') {
    const priority = unsigned(field('priority'), 65535, 'Приоритет')
    const host = validateHost(field('value'), true)
    const params = field('params')
    if (priority === 0 && (host === '.' || params)) {
      throw new Error('При приоритете 0 укажите целевой домен и оставьте SvcParams пустым.')
    }
    const paramsPattern = /^(?:[a-z][a-z0-9-]*(?:=(?:"(?:\\[ -~]|[^"\\\u0000-\u001f\u007f])*"|[a-z0-9_,.:/+@%=-]+))?(?: +|$))+$/i
    if (params && !paramsPattern.test(params)) throw new Error('Укажите SvcParams в формате ключ=значение. Значения с пробелами заключите в кавычки.')
    const target = host === '.' ? host : `${host}.`
    return { mode: 'zone', type, domain, text: `${domain}. ${ttl} IN ${type} ${priority} ${target}${params ? ` ${params}` : ''}\n` }
  }

  let value = field('value')
  if (type === 'A' && !isIpv4(value)) throw new Error('Введите корректный IPv4-адрес.')
  if (type === 'AAAA' && !isIpv6(value)) throw new Error('Введите корректный IPv6-адрес.')
  if (type === 'CNAME' || type === 'MX') value = validateHost(value, type === 'MX')
  if (type === 'TXT') {
    value = fields.value ?? ''
    if (!value.trim() || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Введите однострочное текстовое значение.')
  }
  const priority = type === 'MX' ? unsigned(field('priority'), 65535, 'Приоритет') : undefined
  return { mode: 'api', type, domain, request: {
    version: 1,
    host: dnsZone,
    body: { type, ttl, value, priority, subdomain: domain === dnsZone ? undefined : domain },
  } }
}
