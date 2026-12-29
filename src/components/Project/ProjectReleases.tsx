import { GlassDialog } from '../shared/GlassDialog'
import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { useRef, useState } from 'react'
import { deleteProjectReleases } from '../../services/projects/projectReleases'
import type { ProjectRelease } from '../../types/shared/projectReleases'
import { useQuery } from '@tanstack/react-query'
import { HardDrive, Package, RefreshCw, Trash2 } from 'lucide-react'
import { projectReleasesQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

export function ProjectReleases({ environment, project }: { environment: Environment; project: string }) {
  const { data, isFetching, isError, refetch } = useQuery(projectReleasesQuery(environment, project))
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [targets, setTargets] = useState<ProjectRelease[]>([])
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  const currentKnown = data?.releases.some(release => release.current)
  const canDelete = (release: ProjectRelease) => Boolean(
    currentKnown && !isError && release.deletable && !release.current && !release.protection,
  )
  const available = data?.releases.filter(canDelete) ?? []
  const checked = available.filter(release => selected.includes(release.version))
  const targetsAllowed = targets.length > 0 && targets.every(target =>
    available.some(release => release.version === target.version))
  const busy = deleting || isFetching
  const single = targets.length === 1

  function confirmRemoval(releases: ProjectRelease[]) {
    setTargets(releases)
    setError('')
    dialog.current?.showModal()
  }

  async function removeReleases() {
    if (!targetsAllowed || busy) return
    setDeleting(true)
    setError('')
    try {
      const versions = targets.map(release => release.version)
      const result = await deleteProjectReleases({ data: { environment, project, versions } })
      if (result.error) {
        setError(result.error)
      } else {
        setSelected([])
        toast.success(versions.length === 1 ? `Релиз ${versions[0].slice(0, 10)} удалён.` : `Удалено релизов: ${versions.length}.`)
      }
    } catch {
      setError('Не удалось подтвердить удаление. Проверьте обновлённый список релизов.')
    } finally {
      dialog.current?.close()
      const refreshed = await refetch()
      setSelected(previous => previous.filter(version =>
        refreshed.data?.releases.some(release => release.version === version && release.deletable)))
      setDeleting(false)
    }
  }

  if (!data) {
    return (
      <div className="project-empty dash-section" role="status">
        {isFetching ? 'Измеряем релизы и кэши сборок…' : (
          <div className="project-releases-error">
            <span>Не удалось получить релизы и кэши сборок.</span>
            <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={() => void refetch()}><RefreshCw size={15} /> Повторить</GlassButton>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <section className="project-info-card dash-section">
        <h2><Package size={18} /> Релизы</h2>
        {available.length > 0 && (
          <div className="release-selection">
            <label>
              <input type="checkbox" disabled={busy} checked={checked.length === available.length}
                ref={input => { if (input) input.indeterminate = checked.length > 0 && checked.length < available.length }}
                onChange={event => setSelected(event.target.checked ? available.map(release => release.version) : [])} />
              Выбрать все доступные ({available.length})
            </label>
            {checked.length > 0 && (
              <>
                <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={busy} onClick={() => setSelected([])}>Снять выбор</GlassButton>
                <GlassButton size="sm" pull={false} type="button" className="project-delete-button" disabled={busy} onClick={() => confirmRemoval(checked)}>
                  <Trash2 size={15} /> Удалить выбранные ({checked.length})
                </GlassButton>
              </>
            )}
          </div>
        )}
        {error && <p className="dash-alert" role="alert">{error}</p>}
        {isError && <p className="dash-alert" role="status">Не удалось обновить статусы. Удаление временно недоступно.</p>}
        {!data.imagesAvailable && <p className="dash-muted">Список образов Docker недоступен.</p>}
        {!data.releases.length && <p className="dash-muted">{data.imagesAvailable ? 'Сохранённые релизы не найдены.' : 'Каталоги релизов не найдены.'}</p>}
        <ul className="project-info-list">
          {data.releases.map(release => {
            const entries = release.directory ? [release.directory, ...release.images] : release.images
            const measured = entries.filter(entry => entry.bytes !== null)
            const total = measured.length ? measured.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0) : null
            const partial = measured.length !== entries.length || !data.imagesAvailable
            const status = release.protection ?? (release.current ? 'Текущий релиз' : currentKnown ? 'Предыдущий релиз' : 'Сохранённый релиз')
            return (
              <li key={release.version} className="project-release-row">
                <div>
                  {canDelete(release) ? (
                    <label className="release-choice">
                      <input type="checkbox" disabled={busy} aria-label={`Выбрать релиз ${release.version}`}
                        checked={selected.includes(release.version)}
                        onChange={event => {
                          const add = event.target.checked
                          setSelected(previous => add ? [...previous, release.version] : previous.filter(id => id !== release.version))
                        }} />
                      <strong>{release.version}</strong>
                    </label>
                  ) : <strong>{release.version}</strong>}
                  <span className={release.current ? 'project-runtime-status' : 'dash-muted'} data-status={release.current ? 'online' : undefined}>{status}</span>
                  {entries.map(entry => <code key={entry.name}>{entry.name} · {bytes(entry.bytes)}</code>)}
                </div>
                <div className="release-controls">
                  <span className="numeric" title={partial ? 'Часть размеров недоступна' : 'Размер каталога и образов. Слои могут использоваться другими релизами.'}>
                    {total === null ? '' : partial ? '≥ ' : release.images.length ? '≈ ' : ''}{bytes(total)}
                  </span>
                  {canDelete(release) && !checked.length && (
                    <GlassButton size="sm" pull={false} className="project-delete-button" type="button" disabled={busy}
                      aria-label={`Удалить релиз ${release.version}`} onClick={() => confirmRemoval([release])}>
                      <Trash2 size={15} /> Удалить
                    </GlassButton>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        <GlassDialog ref={dialog} className="project-delete-dialog" aria-labelledby="release-delete-title"
          onCancel={event => { if (deleting) event.preventDefault() }}>
          <form onSubmit={event => { event.preventDefault(); void removeReleases() }}>
            <h2 id="release-delete-title">{single ? 'Удалить предыдущий релиз?' : 'Удалить выбранные релизы?'}</h2>
            <p>Проект <strong>{project}</strong> · Выбрано релизов: {targets.length}</p>
            <ul className="release-confirm-list">
              {targets.map(target => <li key={target.version}>{target.version}</li>)}
            </ul>
            <p>Удалить без возможности отмены: {[targets.some(target => target.directory) && (single ? 'каталог релиза' : 'каталоги релизов'),
              targets.some(target => target.images.length) && 'теги Docker'].filter(Boolean).join(' и ')}.
              Для восстановления потребуется повторное развёртывание.</p>
            {!targetsAllowed && <p className="dash-alert" role="alert">Статусы изменились. Проверьте выбор релизов.</p>}
            <div className="project-delete-actions">
              <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={deleting} onClick={() => dialog.current?.close()}>Отмена</GlassButton>
              <GlassButton material="tinted" size="sm" type="submit" className="project-delete-button confirm" disabled={busy || !targetsAllowed}>
                {deleting ? 'Удаляем…' : single ? 'Удалить релиз' : `Удалить (${targets.length})`}
              </GlassButton>
            </div>
          </form>
        </GlassDialog>
      </section>
      <section className="project-info-card dash-section">
        <h2><HardDrive size={18} /> Кэши сборок</h2>
        {!data.buildkitAvailable && <p className="dash-muted">Данные BuildKit недоступны.</p>}
        {!data.caches.length && <p className="dash-muted">{data.buildkitAvailable
          ? 'Кэши, привязанные к проекту, не найдены.'
          : 'Локальные каталоги кэшей не найдены.'}</p>}
        <ul className="project-info-list">
          {data.caches.map(cache => (
            <li key={cache.name} className="project-release-row">
              <div><code>{cache.name}</code></div>
              <span className="numeric">{cache.approximate ? '≈ ' : ''}{bytes(cache.bytes)}</span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
