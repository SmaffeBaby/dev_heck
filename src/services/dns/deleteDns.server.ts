import { setTimeout as delay } from 'node:timers/promises'
import {
  dnsRecordDomain, dnsZone, type DnsDeleteOutcome, type DnsDeleteResult, type DnsRecord,
} from '../../types/shared/dns'
import { readTimeweb } from './dnsRecords.server'
import { timewebRequest, timewebWriteToken } from './timeweb.server'

const uncertainError = 'Timeweb не подтвердил удаление. Обновите список перед повторной попыткой.'

function deletionError(status: number) {
  if (status === 401 || status === 403) return 'У токена Timeweb нет доступа на удаление записи.'
  if (status === 429) return 'Timeweb ограничил частоту запросов. Попробуйте позже.'
  if (status === 404) return 'Timeweb не нашёл запись по её ID.'
  if (status === 409) return 'Timeweb сообщил о конфликте при удалении записи.'
  return uncertainError
}

export async function deleteTimewebRecords(selected: DnsRecord[]): Promise<DnsDeleteOutcome> {
  const token = timewebWriteToken()
  if (!token) return { results: [], error: 'Настройте серверный токен Timeweb с правом управления доменом.' }

  let current: Map<string, DnsRecord>
  try {
    const readToken = process.env.TIMEWEB_CLOUD_TOKEN?.trim() || token
    current = new Map((await readTimeweb(readToken)).map(record => [record.id, record]))
  } catch {
    return { results: [], error: 'Не удалось сверить выбранные записи с зоной Timeweb. Проверьте доступ к домену.' }
  }

  const results: DnsDeleteResult[] = []
  const pending = selected.values()
  const deadline = AbortSignal.timeout(20_000)
  let stopError: string | undefined
  let nextRequestAt = performance.now()

  const remove = async (fqdn: string, recordId: string) => {
    // Limit this batch to less than Timeweb's per-endpoint rate limit.
    const now = performance.now()
    const scheduledAt = Math.max(now, nextRequestAt)
    nextRequestAt = scheduledAt + 80
    if (scheduledAt > now) await delay(scheduledAt - now, undefined, { signal: deadline })
    if (stopError) throw new Error(stopError)
    return timewebRequest(token, `/api/v2/domains/${encodeURIComponent(fqdn)}/dns-records/${recordId}`,
      { method: 'DELETE', deadline },
    )
  }
  await Promise.all(Array.from({ length: Math.min(4, selected.length) }, async () => {
    for (const original of pending) {
      const { id } = original
      const record = current.get(id)
      if (!record) {
        results.push({ id, status: 'absent' })
        continue
      }
      if (record.name !== original.name || record.type !== original.type
        || record.value !== original.value || record.ttl !== original.ttl) {
        results.push({ id, status: 'failed', error: 'Запись изменилась в Timeweb. Проверьте её перед удалением.' })
        continue
      }
      if (stopError || deadline.aborted) {
        results.push({ id, status: 'failed', error: stopError ?? 'Время запроса истекло. Запустите удаление оставшихся записей.' })
        continue
      }

      const recordId = id.slice('timeweb:'.length)
      try {
        let response = await remove(dnsZone, recordId)
        const host = dnsRecordDomain(record)
        if (response.status === 404 && host !== dnsZone) response = await remove(host, recordId)
        if (response.ok) {
          results.push({ id, status: 'deleted' })
        } else {
          const error = deletionError(response.status)
          if (response.status === 401 || response.status === 403 || response.status === 429) stopError = error
          results.push({ id, status: 'failed', error })
        }
      } catch {
        results.push({ id, status: 'failed', error: stopError ?? uncertainError })
      }
    }
  }))
  return { results }
}
