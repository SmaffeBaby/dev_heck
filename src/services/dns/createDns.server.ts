import { dnsZone } from '../../types/shared/dns'
import type { PreparedDnsRecord } from '../../utils/Dns/newRecord'
import { timewebRequest, timewebWriteToken } from './timeweb.server'

function failure(status: number) {
  if (status === 401 || status === 403) {
    return 'Timeweb отклонил запрос. Проверьте токен и права управления доменом devcheck.ru.'
  }
  if (status === 404) return 'Timeweb не нашёл домен или поддомен.'
  if (status === 409) return 'Такая запись уже существует или конфликтует с другой записью Timeweb.'
  if (status === 400 || status === 422) return 'Timeweb отклонил параметры записи. Проверьте значения и существующие записи хоста.'
  if (status === 429) return 'Timeweb ограничил частоту запросов. Попробуйте позже.'
  return 'Timeweb не подтвердил создание записи. Обновите список перед повторной отправкой.'
}

export async function publishDnsRecord(record: Extract<PreparedDnsRecord, { mode: 'api' }>) {
  const token = timewebWriteToken()
  if (!token) return { error: 'Для добавления записи настройте серверный токен Timeweb с правом управления доменом.' }

  const { version, host, body } = record.request
  const path = `/api/v${version}/domains/${encodeURIComponent(host)}/dns-records`
  const post = (endpoint: string, payload?: typeof body) =>
    timewebRequest(token, endpoint, { method: 'POST', body: payload })

  try {
    let result = await post(path, body)
    // The v2 SRV endpoint expects a registered subdomain.
    if (result.status === 404 && version === 2 && host !== dnsZone) {
      const subdomain = host.slice(0, -dnsZone.length - 1)
      const created = await post(`/api/v1/domains/${dnsZone}/subdomains/${encodeURIComponent(subdomain)}`)
      if (!created.ok && created.status !== 409) return { error: failure(created.status) }
      result = await post(path, body)
    }
    return result.ok ? { domain: record.domain, type: record.type } : { error: failure(result.status) }
  } catch {
    return { error: 'Timeweb не подтвердил создание записи. Обновите список перед повторной отправкой.' }
  }
}
