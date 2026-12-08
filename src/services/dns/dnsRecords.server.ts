import { dnsTypes, dnsZone, isDnsType, isZoneName, normalizeName, type DnsRecord, type DnsSnapshot, type DnsType } from '../../types/shared/dns'
import { assessDns, resolvePublicDns } from './publicDns.server'
import { timewebRequest } from './timeweb.server'

interface TimewebRecord {
  id: number
  fqdn: string
  type: string
  ttl: number
  data: {
    subdomain?: string
    value?: string
    priority?: number
    service?: string
    protocol?: string
    host?: string
    weight?: number
    port?: number
  }
}

interface DnsQuestion {
  name: string
  type: DnsType
}

export async function readTimeweb(token: string): Promise<DnsRecord[]> {
  const response = await timewebRequest(token, `/api/v2/domains/${dnsZone}/dns-records`)
  if (!response.ok) throw new Error('Timeweb API unavailable')
  const { dns_records } = await response.json() as { dns_records: TimewebRecord[] }
  return dns_records.map(({ id, fqdn, type, ttl, data }) => {
    const subdomain = data.subdomain && data.subdomain !== '@' ? data.subdomain : ''
    const labels = type === 'SRV' ? [data.service?.toLowerCase(), data.protocol?.toLowerCase()] : []
    const relative = [subdomain, fqdn].filter(Boolean).join('.')
    const prefix = labels.filter(Boolean).join('.')
    const name = normalizeName(prefix && !relative.toLowerCase().startsWith(`${prefix}.`) ? `${prefix}.${relative}` : relative)
    if (!isZoneName(name)) throw new Error('Invalid Timeweb record name')

    const value = type === 'SRV'
      ? [data.priority ?? 0, data.weight ?? 0, data.port, data.host].join(' ')
      : [data.priority, data.value ?? ''].filter(part => part !== undefined).join(' ')
    return { id: `timeweb:${id}`, name, type, value, ttl: Number.isInteger(ttl) ? ttl : null }
  })
}

async function resolveQuestions(questions: DnsQuestion[]) {
  const deadline = AbortSignal.timeout(12_000)
  const unique = new Map(questions.map(question => [`${question.name}/${question.type}`, question]))
  const pending = unique.entries()
  const results = new Map<string, Awaited<ReturnType<typeof resolvePublicDns>>>()
  await Promise.all(Array.from({ length: Math.min(12, unique.size) }, async () => {
    for (const [key, { name, type }] of pending) {
      if (deadline.aborted) break
      results.set(key, await resolvePublicDns(name, type, deadline))
    }
  }))
  return results
}

export async function readDnsSnapshot(projectNames: string[]): Promise<DnsSnapshot> {
  const token = process.env.TIMEWEB_CLOUD_TOKEN?.trim()
  let notice: string | null = null
  if (token) {
    let records: DnsRecord[] | undefined
    try {
      records = await readTimeweb(token)
    } catch {
      notice = 'Не удалось загрузить зону из Timeweb Cloud. Проверьте доступ токена к домену.'
    }
    if (records) {
      const questions = records.flatMap(({ name, type }) => isDnsType(type) ? [{ name, type }] : [])
      const results = await resolveQuestions(questions)
      return {
        source: 'timeweb', notice,
        records: records.map(record => ({
          ...record,
          check: assessDns(record.type, record.value, results.get(`${record.name}/${record.type}`) ?? null),
        })),
      }
    }
  }

  const questions: DnsQuestion[] = (Object.keys(dnsTypes) as DnsType[])
    .map(type => ({ name: dnsZone, type }))
  for (const name of new Set(projectNames)) {
    if (name === dnsZone || !isZoneName(name)) continue
    for (const type of ['A', 'AAAA', 'CNAME', 'HTTPS'] as const) questions.push({ name, type })
  }
  const results = await resolveQuestions(questions)
  const records = questions.flatMap(({ name, type }) => {
    const answers = results.get(`${name}/${type}`)
    return (answers ?? []).map(({ value, ttl }) => ({
      id: JSON.stringify([name, type, value]), name, type, value, ttl,
      check: assessDns(type, value, answers ?? null),
    }))
  })
  if (results.size < questions.length || [...results.values()].some(result => result === null)) {
    const message = 'Публичный DNS ответил не на все запросы. Часть записей может отсутствовать в списке.'
    notice = notice ? `${notice} ${message}` : message
  }
  return { source: 'public', records, notice }
}
