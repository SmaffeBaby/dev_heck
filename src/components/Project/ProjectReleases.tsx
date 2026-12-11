import { useQuery } from '@tanstack/react-query'
import { HardDrive, Package, RefreshCw } from 'lucide-react'
import { projectReleasesQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

export function ProjectReleases({ environment, project }: { environment: Environment; project: string }) {
  const { data, isFetching, refetch } = useQuery(projectReleasesQuery(environment, project))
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

  const currentKnown = data.releases.some(release => release.current)
  return (
    <>
      <section className="project-info-card dash-section">
        <h2><Package size={18} /> Релизы</h2>
        {!data.imagesAvailable && <p className="dash-muted">Список образов Docker недоступен.</p>}
        {!data.releases.length && <p className="dash-muted">{data.imagesAvailable ? 'Сохранённые релизы не найдены.' : 'Каталоги релизов не найдены.'}</p>}
        <ul className="project-info-list">
          {data.releases.map(release => {
            const entries = release.directory ? [release.directory, ...release.images] : release.images
            const measured = entries.filter(entry => entry.bytes !== null)
            const total = measured.length ? measured.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0) : null
            const partial = measured.length !== entries.length || !data.imagesAvailable
            const status = release.current ? 'Текущий релиз' : currentKnown ? 'Предыдущий релиз' : 'Сохранённый релиз'
            return (
              <li key={release.version} className="project-release-row">
                <div>
                  <strong>{release.version}</strong>
                  <span className={release.current ? 'project-runtime-status' : 'dash-muted'} data-status={release.current ? 'online' : undefined}>{status}</span>
                  {entries.map(entry => <code key={entry.name}>{entry.name} · {bytes(entry.bytes)}</code>)}
                </div>
                <span className="numeric" title={partial ? 'Часть размеров недоступна' : 'Размер каталога и образов. Слои могут использоваться другими релизами.'}>
                  {total === null ? '' : partial ? '≥ ' : release.images.length ? '≈ ' : ''}{bytes(total)}
                </span>
              </li>
            )
          })}
        </ul>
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
