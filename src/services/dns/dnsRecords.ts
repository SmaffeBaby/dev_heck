import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { isDnsType, isTimewebRecordId, isZoneName, normalizeName, type DnsCheck, type DnsDeleteOutcome, type DnsRecord, type DnsSnapshot } from '../../types/shared/dns'
import { prepareDnsRecord, type NewRecordFields } from '../../utils/Dns/newRecord'
import { publicProjectUrl } from '../../utils/Project/publication'
import { isSameOriginForm } from '../../utils/shared/sessionForm.server'
import { getCurrentUser } from '../auth/session'
import { backendJson } from '../backend/client.server'

export const getDnsRecords = createServerFn({ method: 'POST' })
  .validator((names: string[]) => {
    if (!Array.isArray(names) || names.length > 200 || names.some(name =>
      typeof name !== 'string' || !isZoneName(name),
    )) throw new Error('Некорректный список доменных имён.')
    return names
  })
  .handler(async ({ data }) => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    setResponseHeader('Cache-Control', 'private, no-store')
    return backendJson<DnsSnapshot>('/internal/dns/snapshot', [new URL(publicProjectUrl('dev-check')).hostname, ...data])
  })

export const checkDnsRecord = createServerFn({ method: 'POST' })
  .validator((input: { name: string; type: string; value: string }) => {
    if (!input || typeof input.name !== 'string' || typeof input.type !== 'string'
      || typeof input.value !== 'string' || input.value.length > 65_535 || !isDnsType(input.type)) {
      throw new Error('Некорректная DNS-запись.')
    }
    const name = normalizeName(input.name)
    if (!isZoneName(name)) throw new Error('Имя вне зоны devcheck.ru.')
    return { name, type: input.type, value: input.value }
  })
  .handler(async ({ data: { name, type, value } }) => {
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    setResponseHeader('Cache-Control', 'private, no-store')
    return backendJson<DnsCheck>('/internal/dns/check', { name, type, value })
  })

export const addDnsRecord = createServerFn({ method: 'POST' })
  .validator((input: NewRecordFields) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || typeof input.type !== 'string' || typeof input.domain !== 'string' || typeof input.ttl !== 'string'
      || Object.keys(input).length > 12
      || Object.values(input).some(value => typeof value !== 'string' || value.length > 65_535)) {
      throw new Error('Некорректные данные DNS-записи.')
    }
    return input
  })
  .handler(async ({ data }) => {
    if (!isSameOriginForm(getRequest())) return { error: 'Запрос отклонён. Откройте раздел DNS-записей заново.' }
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    setResponseHeader('Cache-Control', 'private, no-store')

    let record
    try {
      record = prepareDnsRecord(data)
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Некорректные данные DNS-записи.' }
    }
    if (record.mode === 'zone') return { error: 'Для этой записи выберите выгрузку .zone.' }
    return backendJson<{ error?: string; domain?: string; type?: typeof record.type }>('/internal/dns/create', record)
  })

export const deleteDnsRecords = createServerFn({ method: 'POST' })
  .validator((records: DnsRecord[]) => {
    if (!Array.isArray(records) || !records.length || records.some(record =>
      !record || typeof record.id !== 'string' || !isTimewebRecordId(record.id)
      || typeof record.name !== 'string' || !isZoneName(record.name)
      || typeof record.type !== 'string' || !/^[A-Z0-9]{1,24}$/.test(record.type)
      || typeof record.value !== 'string' || record.value.length > 65_535
      || (record.ttl !== null && (!Number.isInteger(record.ttl) || record.ttl < 0)),
    )) throw new Error('Некорректный список записей для удаления.')
    return [...new Map(records.map(record => [record.id, record])).values()]
  })
  .handler(async ({ data }): Promise<DnsDeleteOutcome> => {
    if (!isSameOriginForm(getRequest())) return { results: [], error: 'Запрос отклонён. Откройте раздел DNS-записей заново.' }
    if (!await getCurrentUser()) throw redirect({ to: '/login' })
    setResponseHeader('Cache-Control', 'private, no-store')
    return backendJson<DnsDeleteOutcome>('/internal/dns/delete', data)
  })
