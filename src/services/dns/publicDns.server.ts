import { isIP } from 'node:net'
import { dnsTypes, isDnsType, normalizeName, type DnsCheck, type DnsType } from '../../types/shared/dns'

type DnsAnswer = { value: string; ttl: number | null }

function unquoteTxt(value: string) {
  if (!/^"(?:(?:\\[\s\S])|[^"\\])*"(?:\s+"(?:(?:\\[\s\S])|[^"\\])*")*$/.test(value)) return value
  const bytes = [...value.matchAll(/"((?:\\[\s\S]|[^"\\])*)"/g)].map(([, chunk]) => {
    const parts = [...chunk.matchAll(/\\([0-9]{3})|\\([\s\S])|([^\\]+)/g)]
    return Buffer.concat(parts.map(([, decimal, escaped, text]) =>
      decimal ? Buffer.from([Number(decimal)]) : Buffer.from(escaped ?? text),
    ))
  })
  return Buffer.concat(bytes).toString('utf8')
}

function canonicalData(type: string, value: string) {
  const fields = value.trim().split(/\s+/)
  if (type === 'TXT') return value
  if (type === 'AAAA' && isIP(value.trim()) === 6) return new URL(`http://[${value.trim()}]`).hostname
  if (type === 'CNAME' || type === 'NS') return normalizeName(value.trim())
  if (type === 'SOA') return [normalizeName(fields[0]), normalizeName(fields[1] ?? ''), ...fields.slice(2)].join(' ')
  if (type === 'CAA') {
    const parsed = value.trim().match(/^(\d+)\s+(\S+)\s+(.+)$/)
    return parsed ? `${parsed[1]} ${parsed[2].toLowerCase()} ${unquoteTxt(parsed[3])}` : value.trim()
  }
  if (['MX', 'SRV', 'HTTPS', 'SVCB'].includes(type)) {
    const target = type === 'SRV' ? 3 : 1
    if (fields[target] && fields[target] !== '.') fields[target] = normalizeName(fields[target])
    return fields.join(' ')
  }
  return value.trim()
}

export async function resolvePublicDns(name: string, type: DnsType, deadline?: AbortSignal): Promise<DnsAnswer[] | null> {
  const url = new URL('https://dns.google/resolve')
  url.search = new URLSearchParams({ name, type: String(dnsTypes[type]) }).toString()
  const timeout = AbortSignal.timeout(4000)
  try {
    const response = await fetch(url, {
      signal: deadline ? AbortSignal.any([timeout, deadline]) : timeout,
      redirect: 'error',
    })
    if (!response.ok) return null
    const reply = await response.json() as {
      Status?: number
      TC?: boolean
      Answer?: Array<{ name: string; type: number; TTL: number; data: string }>
    }
    if (reply.TC) return null
    if (reply.Status === 3) return []
    if (reply.Status !== 0 || (reply.Answer !== undefined && !Array.isArray(reply.Answer))) return null

    return (reply.Answer ?? [])
      .filter(answer => answer.type === dnsTypes[type] && normalizeName(answer.name) === name)
      .map(answer => ({
        value: type === 'TXT' ? unquoteTxt(answer.data) : answer.data,
        ttl: Number.isInteger(answer.TTL) && answer.TTL >= 0 ? answer.TTL : null,
      }))
  } catch {
    return null
  }
}

export function assessDns(type: string, expected: string, result: DnsAnswer[] | null): DnsCheck {
  const checkedAt = new Date().toISOString()
  const answers = result?.map(answer => answer.value) ?? []
  if (!isDnsType(type)) return { checkedAt, answers, status: 'unsupported' }
  if (result === null) return { checkedAt, answers, status: 'unavailable' }
  if (!answers.length) return { checkedAt, answers, status: 'missing' }

  const matched = answers.some(answer => canonicalData(type, answer) === canonicalData(type, expected))
  if (matched) return { checkedAt, answers, status: 'matched' }
  if ((type === 'SVCB' || type === 'HTTPS') && answers.some(answer => answer.startsWith('\\#'))) {
    return { checkedAt, answers, status: 'unsupported' }
  }
  return { checkedAt, answers, status: 'different' }
}
