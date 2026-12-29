import { GlassDialog } from '../shared/GlassDialog'
import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { useQueryClient } from '@tanstack/react-query'
import { LockKeyhole, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { dashboardQuery, dashboardStorageQuery } from '../../queries/dashboard'
import { deleteBackups, type BackupResult } from '../../services/inventory/deleteBackups'
import type { BackupEntry, Host } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

type Backup = BackupEntry & { host: Host }
type Target = Backup & { deleteId: string }

const problems = {
  busy: 'Копия открыта или на ВМ идёт другая операция.',
  changed: 'Состав копии или список на ВМ изменился. Проверьте содержимое после нового сканирования.',
  protected: 'Удаление этой копии запрещено.',
  failed: 'Ошибка файловой системы. Часть файлов могла быть удалена.',
  unknown: 'Подтверждение от ВМ не получено. Проверьте результат после сканирования.',
}

function total(items: Backup[]) {
  return bytes(items.reduce((sum, item) => sum + item.bytes, 0))
}

export function BackupTable({ backups, empty }: { backups: Backup[]; empty: string }) {
  const client = useQueryClient()
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [targets, setTargets] = useState<Target[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const eligible = new Map(backups.flatMap(item => item.host.available && item.deleteId
    ? [[item.deleteId, { ...item, deleteId: item.deleteId }] as const] : []))
  const chosen = [...eligible.values()].filter(item => selected.includes(item.deleteId))
  const all = eligible.size > 0 && chosen.length === eligible.size
  const confirmedSize = targets.length ? total(targets) : ''
  const overLimit = chosen.length > 200 && [...new Set(chosen.map(item => item.host.id))]
    .some(id => chosen.filter(item => item.host.id === id).length > 200)

  function confirm(items: Target[]) {
    if (!items.length || pending) return
    setTargets(items)
    setConfirmed(false)
    dialog.current?.showModal()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || !targets.length || !confirmed) return
    setPending(true)
    setErrors([])
    const deleted: string[] = []
    const failures: string[] = []
    const environments = new Set(targets.map(item => item.host.id))
    try {
      await Promise.all([...environments].map(async environment => {
        const batch = targets.filter(item => item.host.id === environment)
        const ids = batch.map(item => item.deleteId)
        const result = await deleteBackups({ data: { environment, ids, confirmed } }).catch(() => null)
        for (const item of batch) {
          const status: BackupResult = result?.[item.deleteId] ?? result?.error ?? 'unknown'
          if (status === 'deleted') deleted.push(item.deleteId)
          else failures.push(`${item.host.hostname} · ${item.path} — ${problems[status] ?? problems.unknown}`)
        }
      }))
      setSelected(previous => previous.filter(id => !deleted.includes(id)))
      if (deleted.length) toast.success(`Удалено: ${deleted.length} из ${targets.length}. Данные о дисках обновляются.`)
      setErrors(failures)
      dialog.current?.close()
      await client.invalidateQueries({ queryKey: dashboardStorageQuery.queryKey })
      if (deleted.length) void client.invalidateQueries({ queryKey: dashboardQuery.queryKey })
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      {errors.length > 0 && <ul className="backup-errors" role="alert">{errors.map(message => <li key={message}>{message}</li>)}</ul>}
      {backups.length > 0 ? (
        <>
          <div className="backup-actions">
            <label>
              <input type="checkbox" checked={all} disabled={pending || !eligible.size}
                ref={node => { if (node) node.indeterminate = chosen.length > 0 && !all }}
                onChange={() => setSelected(all ? [] : [...eligible.keys()])} />
              Выбрать все доступные
            </label>
            {!!chosen.length && <span className="numeric">Выбрано: {chosen.length} · {total(chosen)}</span>}
            {overLimit && <span role="alert">За раз можно удалить до 200 копий с каждой ВМ.</span>}
            <GlassButton size="sm" pull={false} type="button" className="project-delete-button" disabled={pending || !chosen.length || overLimit}
              onClick={() => confirm(chosen)}><Trash2 size={15} /> Удалить выбранные</GlassButton>
          </div>
          <div className="project-table-wrap">
            <table className="project-table storage-backup-table">
              <thead><tr><th scope="col">Путь на ВМ</th><th scope="col">Проект</th><th scope="col">Размер на диске</th><th scope="col">Действие</th></tr></thead>
              <tbody>
                {backups.map(item => {
                  const target = item.deleteId ? eligible.get(item.deleteId) : undefined
                  const name = `${item.host.hostname} · ${item.path}`
                  return (
                    <tr className="project-row" key={JSON.stringify([item.host.id, item.path])}
                      data-selected={target && selected.includes(target.deleteId)}>
                      <td><label className="backup-path">
                        <input type="checkbox" aria-label={`Выбрать: ${name}`} disabled={!target || pending}
                          checked={!!target && selected.includes(target.deleteId)}
                          onChange={event => {
                            if (!target) return
                            setSelected(event.target.checked ? [...selected, target.deleteId] : selected.filter(id => id !== target.deleteId))
                          }} />
                        <span><code>{item.path}</code><span className="project-path">{item.host.hostname}{item.directory && ' · Каталог'}</span></span>
                      </label></td>
                      <td>{item.project ?? 'Без проекта'}</td>
                      <td className="numeric">{bytes(item.bytes)}</td>
                      <td>{target ? (
                        <button type="button" className="backup-delete" aria-label={`Удалить: ${name}`}
                          disabled={pending} onClick={() => confirm([target])}><Trash2 size={16} aria-hidden="true" /></button>
                      ) : <span className="backup-protected"><LockKeyhole size={14} /> Только чтение</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {eligible.size < backups.length && <p className="storage-note">«Только чтение» означает, что каталог защищён, ВМ недоступна или проверка копии не завершена.</p>}
        </>
      ) : <p className="storage-note">{empty}</p>}
      <GlassDialog ref={dialog} className="project-delete-dialog backup-dialog" aria-labelledby="backup-title"
        onCancel={event => { if (pending) event.preventDefault() }} onClose={() => setTargets([])}>
        <form onSubmit={submit}>
          <h2 id="backup-title">Удалить резервные копии?</h2>
          <p>Выбрано: <strong>{targets.length}</strong> · {confirmedSize}. Удаление необратимо.</p>
          <ul>{targets.map(item => (
            <li key={item.deleteId}>
              <strong>{item.host.hostname} · {bytes(item.bytes)}</strong>
              <code>{item.path}</code>
              {item.directory && <span>Каталог со всем содержимым · файлов: {item.fileCount}</span>}
            </li>
          ))}</ul>
          <label><input type="checkbox" required checked={confirmed}
            onChange={event => setConfirmed(event.target.checked)} disabled={pending} /> Я проверил список. Эти копии больше не нужны для восстановления или отката.</label>
          <div className="project-delete-actions">
            <GlassButton size="sm" pull={false} className="refresh-button" type="button" onClick={() => dialog.current?.close()} disabled={pending}>Отмена</GlassButton>
            <GlassButton material="tinted" size="sm" className="project-delete-button confirm" type="submit" disabled={pending || !confirmed}>
              {pending ? 'Удаление…' : `Удалить навсегда (${targets.length})`}
            </GlassButton>
          </div>
        </form>
      </GlassDialog>
    </>
  )
}
