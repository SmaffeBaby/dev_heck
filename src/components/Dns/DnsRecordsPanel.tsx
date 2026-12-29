import { GlassInput } from '../liquid-glass/glass-input'
import { GlassDialog } from '../shared/GlassDialog'
import { toast } from '../liquid-glass/glass-toast'
import { GlassSelect } from '../shared/GlassSelect'
import { GlassButton } from '../liquid-glass/glass-button'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { checkDnsRecord, deleteDnsRecords, getDnsRecords } from '../../services/dns/dnsRecords'
import { dnsRecordDomain, dnsZone, isDnsType, isTimewebRecordId, type DnsCheckStatus, type DnsRecord, type DnsSnapshot } from '../../types/shared/dns'
import { recordTabs } from '../../utils/Dns/newRecord'
import { AddDnsRecordDialog } from './AddDnsRecordDialog'

const alphabetic = new Intl.Collator('ru', { numeric: true })

const sortColumns = [
  ['type', 'Тип'], ['name', 'Хост'], ['value', 'Значение'], ['ttl', 'TTL, с'],
] as const
type SortKey = typeof sortColumns[number][0]

const statusLabels: Record<DnsCheckStatus, string> = {
  matched: 'Опубликована',
  different: 'Значение отличается',
  missing: 'Запись не найдена',
  unavailable: 'Ошибка DNS-запроса',
  unsupported: 'Сверка недоступна',
}

const checkTime = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
})

export function DnsRecordsPanel({ projectNames }: { projectNames: string[] }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [domain, setDomain] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'name', descending: false })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [confirmRecords, setConfirmRecords] = useState<DnsRecord[]>([])
  const deleteDialog = useRef<HTMLDialogElement>(null)
  const queryClient = useQueryClient()
  const queryKey = ['dns-records', projectNames] as const
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => getDnsRecords({ data: projectNames, signal }),
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  const recheck = useMutation({
    mutationFn: (record: DnsRecord) => checkDnsRecord({
      data: { name: record.name, type: record.type, value: record.value },
    }),
    onSuccess: (check, checked) => queryClient.setQueryData<DnsSnapshot>(queryKey, previous => previous && ({
      ...previous,
      records: previous.records.map(record => (
        record.id === checked.id && record.value === checked.value ? { ...record, check } : record
      )),
    })),
  })

  const removal = useMutation({
    mutationFn: (records: DnsRecord[]) => deleteDnsRecords({ data: records }),
    onMutate: () => queryClient.cancelQueries({ queryKey, exact: true }),
    onSuccess: ({ results }) => {
      const removedIds = new Set(results.filter(result => result.status !== 'failed').map(result => result.id))
      if (removedIds.size) {
        setSelectedIds(previous => new Set([...previous].filter(id => !removedIds.has(id))))
        queryClient.setQueryData<DnsSnapshot>(queryKey, previous => previous && ({
          ...previous,
          records: previous.records.filter(record => !removedIds.has(record.id)),
        }))
      }
      if (results.length) void refetch()
      deleteDialog.current?.close()
    },
    onError: () => {
      deleteDialog.current?.close()
      void refetch()
    },
  })

  const records = data?.records ?? []
  const extraTypes = [...new Set(records.map(record => record.type))]
    .filter(item => !recordTabs.some(type => type === item)).sort()
  const types = [...recordTabs, ...extraTypes]
  const domains = [dnsZone, ...[...new Set(records.map(dnsRecordDomain))].filter(name => name !== dnsZone).sort(alphabetic.compare)]
  const selectedDomain = domains.includes(domain) ? domain : ''
  const term = search.trim().toLowerCase()
  const visible = records.filter(record =>
    (!selectedDomain || selectedDomain === dnsRecordDomain(record))
      && (!type || type === record.type) && [record.name, record.type, record.value]
        .some(value => value.toLowerCase().includes(term)),
  ).sort((left, right) => {
    const key = sort.key
    if (key === 'ttl' && (left.ttl === null || right.ttl === null)) {
      return Number(left.ttl === null) - Number(right.ttl === null)
    }
    const order = key === 'ttl' ? (left.ttl ?? 0) - (right.ttl ?? 0) : alphabetic.compare(left[key], right[key])
    return sort.descending ? -order : order
  })
  const busy = isFetching || recheck.isPending || removal.isPending
  const canDelete = data?.source === 'timeweb'
  const selected = canDelete ? records.filter(record => selectedIds.has(record.id)) : []
  const visibleIds = canDelete ? visible.filter(record => isTimewebRecordId(record.id)).map(record => record.id) : []
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedIds.has(id))
  const visibleSelectedCount = visibleIds.filter(id => selectedIds.has(id)).length
  const hiddenSelectedCount = selected.length - visibleSelectedCount
  const removalResults = removal.data?.results
  const deletedCount = removalResults?.filter(result => result.status === 'deleted').length ?? 0
  const absentCount = removalResults?.filter(result => result.status === 'absent').length ?? 0
  const failed = removalResults?.filter(result => result.status === 'failed') ?? []
  const removalTargets = new Map(removal.variables?.map(record => [record.id, record]))

  function setSelection(ids: string[], checked: boolean) {
    setSelectedIds(previous => {
      const next = new Set(previous)
      for (const id of ids) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  function confirmDeletion(records: DnsRecord[]) {
    setConfirmRecords(records.map(({ id, type, name, value, ttl }) => ({ id, type, name, value, ttl })))
    deleteDialog.current?.showModal()
  }

  return (
    <section className="project-info-card dns-panel" aria-label="Список DNS-записей">
      <div className="dns-toolbar">
        <div className="dns-domain-filter">
          <span>Домен</span>
          <GlassSelect label="Фильтр по домену" value={selectedDomain}
            options={[{ value: '', label: 'Все' }, ...domains.map(domain => ({ value: domain, label: domain }))]}
            onChange={setDomain} />
        </div>
        <GlassInput size="sm" className="dns-search" start={<Search size={16} aria-hidden="true" />}
          clearLabel="Очистить поиск" type="search" aria-label="Поиск по DNS-записям" placeholder="Поиск по записям" value={search}
            onValueChange={setSearch} />
        <GlassButton size="sm" pull={false} className="refresh-button dns-refresh" disabled={busy} onClick={() => { recheck.reset(); void refetch() }}>
          <RefreshCw size={15} className={isFetching ? 'spin' : undefined} aria-hidden="true" />
          {isFetching ? 'Проверяем…' : 'Проверить все'}
        </GlassButton>
        <AddDnsRecordDialog domains={domains} selectedDomain={selectedDomain} selectedType={type}
          onAdded={recordType => {
            toast.success('Запись добавлена в Timeweb Cloud.')
            setSearch('')
            setDomain('')
            setType(recordType)
            void refetch()
          }} />
      </div>
      <div className="dns-type-filters" role="group" aria-label="Фильтр по типу записи">
        {['', ...types].map(item => (
          <button type="button" key={item} aria-pressed={type === item} onClick={() => setType(item)}>
            {item || 'Все'}
          </button>
        ))}
      </div>
      {selected.length > 0 && (
        <div className="dns-selection">
          <span role="status">
            Выбрано записей: {selected.length}
            {hiddenSelectedCount > 0 && ` · скрыто фильтрами: ${hiddenSelectedCount}`}
          </span>
          <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={busy} onClick={() => setSelectedIds(new Set())}>
            Снять выбор
          </GlassButton>
          <GlassButton size="sm" pull={false} type="button" className="project-delete-button" disabled={busy} onClick={() => confirmDeletion(selected)}>
            <Trash2 size={15} aria-hidden="true" /> Удалить выбранные
          </GlassButton>
        </div>
      )}
      {(deletedCount > 0 || absentCount > 0) && (
        <p className="dns-source dns-add-result" role="status">
          {[deletedCount > 0 && `Удалено записей: ${deletedCount}`,
            absentCount > 0 && `Уже отсутствовали в Timeweb: ${absentCount}`].filter(Boolean).join('. ')}.
        </p>
      )}
      {removal.data?.error && <p className="dash-alert" role="alert">{removal.data.error}</p>}
      {removal.isError && <p className="dash-alert" role="alert">Удаление не подтверждено. Проверьте список перед повторной попыткой.</p>}
      {failed.length > 0 && (
        <div className="dash-alert dns-delete-errors" role="alert">
          <p>Не удалось удалить записи: {failed.length}.</p>
          <ul>{failed.map(result => {
            const record = removalTargets.get(result.id)
            return <li key={result.id}><strong>{record?.type} {record?.name}</strong> <code>{record?.value}</code> · {result.error}</li>
          })}</ul>
        </div>
      )}
      {data && (
        <p className="dns-source">
          {data.source === 'timeweb'
            ? 'Записи из Timeweb Cloud'
            : 'Публичные записи домена и известных адресов проектов. TTL показывает остаток времени в кэше.'}
        </p>
      )}
      {data?.notice && <p className="dash-alert" role="status">{data.notice}</p>}
      {isError && <p className="dash-alert" role="alert">Не удалось обновить список DNS-записей.</p>}
      {recheck.isError && <p className="dash-alert" role="alert">Проверка записи не завершилась. Попробуйте ещё раз.</p>}
      {!data && !isError && <p className="dns-source" role="status">Загружаем DNS-записи…</p>}
      {data && (
        <div className="project-table-wrap" aria-busy={busy}>
          <table className={canDelete ? "project-table dns-table dns-table-selectable" : "project-table dns-table"} aria-label="DNS-записи и результаты проверки">
            <thead>
              <tr>
                {canDelete && (
                  <th scope="col" className="dns-select-cell">
                    <input type="checkbox" className="dns-select-record" aria-label="Выбрать все видимые записи"
                      checked={allVisibleSelected} disabled={busy || !visibleIds.length}
                      ref={input => { if (input) input.indeterminate = visibleSelectedCount > 0 && !allVisibleSelected }}
                      onChange={event => setSelection(visibleIds, event.target.checked)} />
                  </th>
                )}
                {sortColumns.map(([key, label]) => {
                  const active = sort.key === key
                  const Icon = active ? (sort.descending ? ArrowDown : ArrowUp) : ArrowUpDown
                  return (
                    <th key={key} scope="col" aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                      <button type="button" className="dns-sort"
                        onClick={() => setSort({ key, descending: active && !sort.descending })}>
                        {label}<Icon size={13} aria-hidden="true" />
                      </button>
                    </th>
                  )
                })}
                <th scope="col">Статус</th><th scope="col">Действия</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(record => {
                const checking = recheck.isPending && recheck.variables.id === record.id
                const deletable = canDelete && isTimewebRecordId(record.id)
                const checked = deletable && selectedIds.has(record.id)
                return (
                  <tr className="project-row" key={record.id} data-selected={checked || undefined}>
                    {canDelete && (
                      <td className="dns-select-cell">
                        {deletable && (
                          <input type="checkbox" className="dns-select-record"
                            aria-label={`Выбрать ${record.type} ${record.name}, ${record.value}`}
                            checked={checked} disabled={busy}
                            onChange={event => setSelection([record.id], event.target.checked)} />
                        )}
                      </td>
                    )}
                    <th scope="row">{record.type}</th>
                    <td><code>{record.name}</code></td>
                    <td><code>{record.value || '""'}</code></td>
                    <td>{record.ttl ?? '—'}</td>
                    <td>
                      <span className="dns-status" data-status={record.check.status}>{statusLabels[record.check.status]}</span>
                      <time className="dns-checked-at" dateTime={record.check.checkedAt}>
                        {checkTime.format(new Date(record.check.checkedAt))}
                      </time>
                      {record.check.status === 'different' && (
                        <span className="dns-answers">Ответ DNS <code>{record.check.answers.join(', ')}</code></span>
                      )}
                    </td>
                    <td>
                      <div className="dns-row-actions">
                        {isDnsType(record.type) && (
                          <GlassButton size="sm" pull={false} className="refresh-button dns-recheck" disabled={busy}
                            aria-label={`Проверить ${record.type} ${record.name}, ${record.value}`}
                            onClick={() => recheck.mutate(record)}>
                            {checking ? 'Проверяем…' : 'Проверить'}
                          </GlassButton>
                        )}
                        {deletable && (
                          <GlassButton size="sm" pull={false} className="project-delete-button dns-delete-row" type="button" disabled={busy}
                            aria-label={`Удалить ${record.type} ${record.name}, ${record.value}`} title="Удалить запись"
                            onClick={() => confirmDeletion([record])}>
                            <Trash2 size={15} aria-hidden="true" />
                          </GlassButton>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {!visible.length && (
                <tr className="project-row"><td colSpan={canDelete ? 7 : 6}>
                  {records.length ? 'По заданным фильтрам записей нет.' : 'Нет записей для отображения.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      <GlassDialog ref={deleteDialog} className="project-delete-dialog dns-delete-dialog"
        aria-labelledby="dns-delete-heading" aria-describedby="dns-delete-description"
        onCancel={event => { if (removal.isPending) event.preventDefault() }}>
        <form onSubmit={event => {
          event.preventDefault()
          if (!busy && confirmRecords.length) {
            removal.mutate(confirmRecords)
          }
        }}>
          <h2 id="dns-delete-heading">{confirmRecords.length === 1 ? 'Удалить DNS-запись?' : 'Удалить DNS-записи?'}</h2>
          <p id="dns-delete-description">Записи будут удалены из зоны {dnsZone} в Timeweb Cloud.</p>
          <ul className="dns-delete-list">
            {confirmRecords.map(record => (
              <li key={record.id}><strong>{record.type} {record.name}</strong><code>{record.value || '""'}</code></li>
            ))}
          </ul>
          <div className="project-delete-actions">
            <GlassButton size="sm" pull={false} type="button" autoFocus className="refresh-button" disabled={removal.isPending}
              onClick={() => deleteDialog.current?.close()}>Отмена</GlassButton>
            <GlassButton material="tinted" size="sm" type="submit" className="project-delete-button confirm" disabled={busy || !confirmRecords.length}>
              {removal.isPending ? 'Удаляем…' : `Удалить (${confirmRecords.length})`}
            </GlassButton>
          </div>
        </form>
      </GlassDialog>
    </section>
  )
}
