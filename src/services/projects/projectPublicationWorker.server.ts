import { publicationDnsInterval } from '../../types/shared/publication'
import { prepareDnsRecord } from '../../utils/Dns/newRecord'
import { publicProjectAddress, publicProjectUrl } from '../../utils/Project/publication'
import { publishDnsRecord } from '../dns/createDns.server'
import { readTimeweb } from '../dns/dnsRecords.server'
import { resolvePublicDns } from '../dns/publicDns.server'
import { timewebWriteToken } from '../dns/timeweb.server'
import { invalidateInventory } from '../inventory/inventory.server'
import { runRemotePython } from '../ssh/runRemotePython.server'
import { claimPublication, completePublicationStep } from './publicationJobs.server'

type Job = NonNullable<ReturnType<typeof claimPublication>>
type RemoteOperation = 'prepare' | 'publish' | 'verify'

const remoteErrors: Record<number, string> = {
  3: 'В каталоге проекта нужен обычный файл index.html размером до 64 КиБ.',
  5: 'Этот адрес уже назначен другому проекту.',
  6: 'Сервер публикации не смог подтвердить состояние сайта. Повторите публикацию.',
}

function runPublication(operation: RemoteOperation, name: string) {
  return runRemotePython('dev', 'publish-public-project.py', [operation, name], {
    timeout: operation === 'publish' ? 82 : 12,
    passSudoPassword: true,
  })
}

async function dnsIsReady(host: string) {
  const [ipv4, ipv6] = await Promise.all([resolvePublicDns(host, 'A'), resolvePublicDns(host, 'AAAA')])
  return ipv4?.length === 1 && ipv4[0].value === publicProjectAddress && ipv6?.length === 0
}

async function ensurePublicationDns(host: string) {
  const readToken = process.env.TIMEWEB_CLOUD_TOKEN?.trim() || timewebWriteToken()
  if (!readToken) {
    return await dnsIsReady(host) ? null : 'Для создания DNS-записи нужен токен Timeweb с правом управления доменом.'
  }

  let entries: Awaited<ReturnType<typeof readTimeweb>>
  try {
    entries = await readTimeweb(readToken)
  } catch {
    return await dnsIsReady(host) ? null : 'Не удалось прочитать DNS-зону Timeweb. Проверьте токен и доступ к домену.'
  }
  const records = entries.filter(record => record.name === host)
  const addresses = records.filter(record => record.type === 'A')
  if (records.some(record => record.type === 'AAAA' || record.type === 'CNAME')
    || addresses.some(record => record.value !== publicProjectAddress)) {
    return 'В Timeweb уже есть конфликтующая DNS-запись для этого адреса. Проверьте записи A, AAAA и CNAME.'
  }
  if (addresses.length) return null

  const record = prepareDnsRecord({ type: 'A', domain: host, ttl: '600', value: publicProjectAddress })
  if (record.mode !== 'api') throw new Error('Invalid public project DNS record')
  const result = await publishDnsRecord(record)
  if (result.error) {
    // The provider may have accepted the record before the connection closed.
    try {
      const current = (await readTimeweb(readToken)).filter(entry => entry.name === host)
      if (current.some(entry => entry.type === 'A') && current.every(entry =>
        entry.type !== 'CNAME' && entry.type !== 'AAAA' && (entry.type !== 'A' || entry.value === publicProjectAddress),
      )) return null
    } catch {
      // Preserve the original Timeweb error if the follow-up read fails.
    }
    return result.error
  }
  return null
}

async function advance(job: Job) {
  const host = new URL(publicProjectUrl(job.name)).hostname
  const started = Date.now()
  const retryAt = started + publicationDnsInterval
  const error = (message: string) => completePublicationStep(job, 'error', started, message)

  if (job.phase === 'preparing' || job.phase === 'dns') {
    const { code } = await runPublication('prepare', job.name)
    if (code === 8) return completePublicationStep(job, job.phase, retryAt)
    if (code !== 0) return error(remoteErrors[code] ?? 'Не удалось подготовить публикацию проекта.')

    if (job.phase === 'preparing') {
      const dnsError = await ensurePublicationDns(host)
      return dnsError ? error(dnsError) : completePublicationStep(job, 'dns')
    }
    return await dnsIsReady(host)
      ? completePublicationStep(job, 'publishing')
      : completePublicationStep(job, 'dns', retryAt)
  }

  if (job.phase !== 'publishing' && job.phase !== 'https') return
  const { code } = await runPublication(job.phase === 'https' ? 'verify' : 'publish', job.name)
  if (code === 0) {
    invalidateInventory()
    return completePublicationStep(job, 'published')
  }
  if (code === 4) return completePublicationStep(job, 'dns', retryAt)
  if (code === 7) return completePublicationStep(job, 'https', Date.now() + publicationDnsInterval)
  if (code === 8) return completePublicationStep(job, job.phase, retryAt)
  return error(remoteErrors[code] ?? 'Не удалось подтвердить публикацию проекта.')
}

export function startProjectPublicationWorker() {
  const running = new Set<Promise<void>>()

  function tick() {
    try {
      while (running.size < 3) {
        const job = claimPublication()
        if (!job) break
        const work = advance(job).catch(() => {
          if (job.phase === 'preparing') {
            completePublicationStep(job, 'error', Date.now(), 'Сервер публикации недоступен. Повторите попытку.')
          } else {
            completePublicationStep(job, job.phase, Date.now() + publicationDnsInterval)
          }
        }).catch(error => console.error('Publication status update failed:', error))
          .finally(() => running.delete(work))
        running.add(work)
      }
    } catch (error) {
      console.error('Publication queue unavailable:', error)
    }
  }

  const timer = setInterval(tick, 2000)
  timer.unref()
  tick()
  return async () => {
    clearInterval(timer)
    await Promise.allSettled(running)
  }
}
