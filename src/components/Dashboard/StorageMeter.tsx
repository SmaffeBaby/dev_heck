import { useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Disk, DiskStorage, StorageCategory } from '../../types/shared/inventory'
import { MeterDial } from './MeterDial'
import { bytes } from '../../utils/shared/formatBytes'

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

// Adapted from the React Bits ContextMeter for filesystem volumes.
const colors: Record<StorageCategory, string> = {
  dockerImages: '#547bf1', system: '#23b69c', dockerVolumes: '#f3a43e', swap: '#af78e6',
  backups: '#ef7186', logs: '#339dcb', users: '#85b644', project: '#7765dc',
  dockerContainers: '#159590', dockerCache: '#c98249', dockerOther: '#a18bae',
  other: '#8394ae', trash: '#bd658a',
}

function volumeItems(disk: Disk, storage?: DiskStorage | null) {
  const items = (storage?.entries ?? []).map(entry => ({
    id: JSON.stringify([entry.category, entry.project]),
    label: labels[entry.category] + (entry.project ? ' · ' + entry.project : ''),
    size: entry.bytes,
    color: colors[entry.category],
  }))
  const measured = items.reduce((sum, item) => sum + item.size, 0)
  if (disk.usedBytes > measured) {
    items.push({
      id: 'unclassified',
      label: !storage ? 'Занято' : storage.partial ? 'Занято без разбивки' : 'Занято без разбивки по файлам',
      size: disk.usedBytes - measured,
      color: storage ? '#8695ab' : colors.dockerImages,
    })
  }
  return { items, measured }
}

export function StorageMeter({ disk, storage }: { disk: Disk; storage?: DiskStorage | null }) {
  const [open, setOpen] = useState(disk.path === '/')
  const [hover, setHover] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [pinned, setPinned] = useState<string | null>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const id = useId()
  const { items, measured } = volumeItems(disk, storage)
  const selected = items.find(item => item.id === (hover ?? focus ?? pinned))

  function toggleOpen() {
    setOpen(!open)
    setHover(null)
    setFocus(null)
    setPinned(null)
  }

  return (
    <div className="storage-meter" data-open={open} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault()
        toggleOpen()
        toggle.current?.focus({ preventScroll: true })
      }
    }}>
      <button type="button" ref={toggle} className="storage-meter-toggle" onClick={toggleOpen}
        aria-expanded={open} aria-controls={id}
        aria-label={`Том ${disk.path}, занято ${bytes(disk.usedBytes)} из ${bytes(disk.totalBytes)}`}>
        <MeterDial used={disk.usedBytes} total={disk.totalBytes} items={items} selected={selected} />
        <span className="storage-meter-reading">
          <strong>{selected?.label ?? <code>{disk.path}</code>}</strong>
          <span>{!selected && 'Занято '}{bytes(selected?.size ?? disk.usedBytes)} из {bytes(disk.totalBytes)}</span>
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div className="storage-meter-clip" id={id} inert={!open} aria-hidden={!open}>
        <div>
          <div className="storage-meter-body">
            {storage && items.length > 0 && (
              <div className="storage-meter-list" onPointerLeave={() => setHover(null)}>
                {items.map(item => (
                  <button type="button" key={item.id} className="storage-meter-row"
                    aria-pressed={pinned === item.id} data-active={selected === item}
                    onPointerEnter={event => { if (event.pointerType === 'mouse') setHover(item.id) }}
                    onFocus={event => { if (event.currentTarget.matches(':focus-visible')) setFocus(item.id) }}
                    onBlur={() => setFocus(null)}
                    onClick={() => setPinned(pinned === item.id ? null : item.id)}>
                    <i style={{ background: item.color }} />
                    <span>{item.label}</span>
                    <span className="storage-meter-bar" aria-hidden="true">
                      <span style={{
                        background: item.color,
                        width: open && disk.totalBytes && item.size ? `max(2px, ${Math.min(100, item.size / disk.totalBytes * 100)}%)` : '0%',
                      }} />
                    </span>
                    <strong>{bytes(item.size)}</strong>
                  </button>
                ))}
              </div>
            )}
            <div className="storage-meter-free"><span>Свободно</span><strong>{bytes(disk.freeBytes)}</strong></div>
            {!storage && <p className="storage-note">Детализация тома недоступна.</p>}
            {storage?.partial && <p className="storage-note">Сканирование тома завершилось частично.</p>}
            {measured > disk.usedBytes && <p className="storage-note">Объём файлов по результатам сканирования — {bytes(measured)}. Он может отличаться от показателя файловой системы.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}
