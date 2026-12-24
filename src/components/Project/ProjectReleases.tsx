import { useRef, useState } from 'react'
import { deleteProjectRelease } from '../../services/projects/projectReleases'
import type { ProjectRelease } from '../../types/shared/projectReleases'
import { useQuery } from '@tanstack/react-query'
import { HardDrive, Package, RefreshCw, Trash2 } from 'lucide-react'
import { projectReleasesQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

export function ProjectReleases({ environment, project }: { environment: Environment; project: string }) {
  const { data, isFetching, isError, refetch } = useQuery(projectReleasesQuery(environment, project))
  const dialog = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<ProjectRelease>()
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const currentKnown = data?.releases.some(release => release.current)
  const canDelete = (release: ProjectRelease) => Boolean(
    currentKnown && !isError && release.deletable && !release.current && !release.protection,
  )
  const targetAllowed = data?.releases.some(release => release.version === target?.version && canDelete(release))

  async function removeRelease() {
    if (!target || !targetAllowed || deleting || isFetching) return
    setDeleting(true)
    setError('')
    try {
      const result = await deleteProjectRelease({ data: { environment, project, version: target.version } })
      if (result.error) {
        setError(result.error)
      } else {
        dialog.current?.close()
        setNotice(`Релиз ${target.version.slice(0, 10)} удалён.`)
      }
    } catch {
      setError('Не удалось подтвердить удаление. Проверьте обновлённый список релизов.')
    } finally {
      setDeleting(false)
      await refetch()
    }
  }

  if (!data) {
    return (
      <div className="project-empty dash-section" role="status">
        {isFetching ? 'Измеряем релизы и кэши сборок…' : (
          <div className="project-releases-error">
            <span>Не удалось получить релизы и кэши сборок.</span>
            <button type="button" className="refresh-button" onClick={() => void refetch()}><RefreshCw size={15} /> Повторить</button>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <section className="project-info-card dash-section">
        <h2><Package size={18} /> Релизы</h2>
        {notice && <p className="dash-muted" role="status">{notice}</p>}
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
                  <strong>{release.version}</strong>
                  <span className={release.current ? 'project-runtime-status' : 'dash-muted'} data-status={release.current ? 'online' : undefined}>{status}</span>
                  {entries.map(entry => <code key={entry.name}>{entry.name} · {bytes(entry.bytes)}</code>)}
                </div>
                <div className="release-controls">
                  <span className="numeric" title={partial ? 'Часть размеров недоступна' : 'Размер каталога и образов. Слои могут использоваться другими релизами.'}>
                    {total === null ? '' : partial ? '≥ ' : release.images.length ? '≈ ' : ''}{bytes(total)}
                  </span>
                  {canDelete(release) && (
                    <button className="project-delete-button" type="button" disabled={deleting || isFetching}
                      aria-label={`Удалить релиз ${release.version}`}
                      onClick={() => {
                        setTarget(release)
                        setError('')
                        setNotice('')
                        dialog.current?.showModal()
                      }}>
                      <Trash2 size={15} /> Удалить
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
        <dialog ref={dialog} className="project-delete-dialog" aria-labelledby="release-delete-title"
          onCancel={event => { if (deleting) event.preventDefault() }}>
          <form onSubmit={event => { event.preventDefault(); void removeRelease() }}>
            <h2 id="release-delete-title">Удалить предыдущий релиз?</h2>
            <p>Проект <strong>{project}</strong> · {target?.version}</p>
            <p>Удалить без возможности отмены: {[target?.directory && 'каталог релиза', Boolean(target?.images.length) && 'теги Docker этого релиза'].filter(Boolean).join(' и ')}.
              Восстановление потребует повторного развёртывания.</p>
            {error && <p className="dash-alert" role="alert">{error}</p>}
            <div className="project-delete-actions">
              <button type="button" className="refresh-button" disabled={deleting} onClick={() => dialog.current?.close()}>Отмена</button>
              <button type="submit" className="project-delete-button confirm" disabled={deleting || isFetching || !targetAllowed}>
                {deleting ? 'Удаляем…' : 'Удалить релиз'}
              </button>
            </div>
          </form>
        </dialog>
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
