import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { dashboardStorageQuery } from '../../queries/dashboard'
import type { Disk, DiskStorage, Host, StorageCategory } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'
import { DashboardSectionLoading } from './DashboardLoading'

const labels: Record<StorageCategory, string> = {
  project: 'Каталог проекта',
  backups: 'Резервные копии',
  trash: 'Корзина проектов',
  logs: 'Системные журналы',
  users: 'Домашние каталоги',
  system: 'Система и приложения',
  swap: 'Файл подкачки',
  other: 'Прочие файлы',
  dockerImages: 'Docker · образы и слои',
  dockerVolumes: 'Docker · тома',
  dockerContainers: 'Docker · контейнеры и их логи',
  dockerCache: 'Docker · кэш сборки',
  dockerOther: 'Docker · прочие данные',
}

const projectOrder = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })

function VolumeBreakdown({ disk, storage }: { disk: Disk; storage?: DiskStorage | null }) {
  const measured = storage?.entries.reduce((total, entry) => total + entry.bytes, 0) ?? 0
  const difference = disk.usedBytes - measured

  return (
    <details className="storage-volume" open={disk.path === '/'}>
      <summary><ChevronDown size={16} /><code>{disk.path}</code><strong>{bytes(disk.usedBytes)} занято</strong></summary>
      {storage ? (
        <>
          <dl className="storage-entries">
            {storage.entries.map(entry => (
              <div key={JSON.stringify([entry.category, entry.project])}>
                <dt>{labels[entry.category]}{entry.project && <span> · {entry.project}</span>}</dt>
                <dd className="numeric">{bytes(entry.bytes)}</dd>
              </div>
            ))}
            {difference > 0 && (
              <div><dt>Занято без разбивки{storage.partial ? '' : ' по файлам'}</dt><dd className="numeric">{bytes(difference)}</dd></div>
            )}
          </dl>
          {storage.partial && <p className="storage-note">Сканирование тома завершилось частично.</p>}
          {difference < 0 && <p className="storage-note">Объём файлов по результатам сканирования — {bytes(measured)}. Он может отличаться от показателя файловой системы.</p>}
        </>
      ) : <p className="storage-note">Детализация тома недоступна.</p>}
    </details>
  )
}

export function StorageBreakdown({ hosts, usedBytes }: { hosts: Host[]; usedBytes: number | null }) {
  const [sort, setSort] = useState('size')
  const { data, isPending } = useQuery(dashboardStorageQuery)
  const volumes = hosts.flatMap(host => host.disks.map(disk => ({ host, disk, storage: data?.[host.id]?.[disk.path] })))
  const backupCount = volumes.reduce((total, volume) => total + (volume.storage?.backupCount ?? 0), 0)
  const backups = volumes.flatMap(({ host, storage }) => storage?.backups.map(backup => ({ host, ...backup })) ?? [])
  backups.sort((a, b) => {
    const byProject = a.project === null ? Number(b.project !== null) : b.project === null ? -1 : projectOrder.compare(a.project, b.project)
    return (sort === 'project' ? byProject : 0) || b.bytes - a.bytes || projectOrder.compare(a.path, b.path)
  })
  const partial = hosts.some(host => !host.available || !host.disks.length)
    || volumes.some(volume => !volume.storage || volume.storage.partial)

  return (
    <section className="dash-section storage-section" aria-labelledby="storage-title">
      <h2 id="storage-title">Что занимает место</h2>
      {isPending ? <DashboardSectionLoading title="Загружаем сводку по дискам" detail="Использование томов, резервные копии и данные Docker" /> : (
        <>
          <div className="projects-panel">
            <div className="project-toolbar storage-toolbar">
              <h3>Использование дисков</h3>
              {usedBytes !== null && <strong className="numeric">{bytes(usedBytes)} занято на томах ВМ</strong>}
            </div>
            {hosts.map(host => (
              <section className="storage-host" key={host.id} aria-label={host.hostname}>
                <h4>{host.label} <span className="dash-muted">· {host.hostname}</span></h4>
                {host.disks.map(disk => <VolumeBreakdown key={disk.path} disk={disk} storage={data?.[host.id]?.[disk.path]} />)}
                {!host.disks.length && <p className="storage-note">Данные о томах недоступны.</p>}
              </section>
            ))}
          </div>
          <div className="projects-panel storage-backups">
            <div className="project-toolbar storage-toolbar">
              <h3>Резервные копии</h3>
              {backups.length > 0 && (
                <div className="project-controls">
                  <select aria-label="Сортировка резервных копий" value={sort} onChange={event => setSort(event.target.value)}>
                    <option value="size">По размеру</option>
                    <option value="project">По проекту</option>
                  </select>
                </div>
              )}
            </div>
            {backups.length > 0 ? (
              <div className="project-table-wrap">
                <table className="project-table storage-backup-table">
                  <thead><tr><th scope="col">Путь на ВМ</th><th scope="col">Проект</th><th scope="col">Размер на диске</th></tr></thead>
                  <tbody>
                    {backups.map(backup => (
                      <tr className="project-row" key={JSON.stringify([backup.host.id, backup.path])}>
                        <td><code>{backup.path}</code><span className="project-path">{backup.host.hostname}</span></td>
                        <td>{backup.project ?? 'Без проекта'}</td>
                        <td className="numeric">{bytes(backup.bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="storage-note">{volumes.some(volume => volume.storage) ? 'На просканированных томах резервные копии не найдены.' : 'Данные о резервных копиях недоступны.'}</p>}
            {partial && volumes.some(volume => volume.storage) && <p className="storage-note">Часть томов просканирована не полностью или недоступна.</p>}
            {backups.length < backupCount && <p className="storage-note">Показано {backups.length} из {backupCount} копий, отобранных по размеру на каждом томе.</p>}
          </div>
        </>
      )}
    </section>
  )
}
