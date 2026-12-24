import { cpuDetails } from '../../utils/shared/cpu'
import { ChevronDown, Cpu, HardDrive, MemoryStick, Server } from 'lucide-react'
import type { Host } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'
import { magnitude } from '../../utils/shared/formatNumbers'
import { CapacityBar } from './CapacityBar'

export function VirtualMachineCard({ host }: { host: Host }) {
  const disk = host.disks.find(volume => volume.path === '/')

  return (
    <section className="machine-card">
      <div className="machine-header">
        <div className="machine-icon"><Server size={18} /></div>
        <div>
          <h3>{host.hostname}</h3>
          <p>{host.label}</p>
        </div>
        <span className={`connection ${host.available ? 'is-online' : ''}`}>
          <span />{host.available ? 'На связи' : 'Недоступна'}
        </span>
      </div>
      {disk && (
        <div className="machine-metric">
          <div className="machine-metric-label"><span><HardDrive size={14} /> Системный том <code>/</code></span><strong>{bytes(disk.freeBytes)} из {bytes(disk.totalBytes)} свободно</strong></div>
          <CapacityBar used={disk.usedBytes} total={disk.totalBytes} label={`Занято на системном томе ${host.hostname}`} />
        </div>
      )}
      {host.memory && (
        <div className="machine-ram">
          <div className="machine-metric-label">
            <span><MemoryStick size={14} /> RAM ВМ</span>
            <strong>{bytes(host.memory.usedBytes)} <span className="dash-muted">/ {bytes(host.memory.totalBytes)}</span></strong>
          </div>
          <CapacityBar used={host.memory.usedBytes} total={host.memory.totalBytes} label={`Занято RAM ВМ ${host.hostname}`} />
        </div>
      )}
      {host.available && (
        <div className="machine-cpu">
          <div className="machine-metric-label">
            <span><Cpu size={14} /> Загрузка CPU</span>
            <strong>{host.cpuPercent === null ? '—' : `${magnitude.format(host.cpuPercent)}%`}</strong>
          </div>
          {host.cpuPercent !== null && <CapacityBar used={host.cpuPercent} total={100} label={`Загрузка CPU ${host.hostname}`} />}
          {host.cpuInfo?.cores && <p className="cpu-details">{cpuDetails(host.cpuInfo, host.cpuPercent)}</p>}
        </div>
      )}
      {host.disks.length > 1 && (
        <details className="volume-details">
          <summary>Все тома <ChevronDown size={14} /></summary>
          {host.disks.map(volume => (
            <div className="volume-row" key={volume.path}>
              <code>{volume.path}</code><span>{bytes(volume.freeBytes)} из {bytes(volume.totalBytes)} свободно</span>
            </div>
          ))}
        </details>
      )}
      {!host.available && <p className="machine-message">Данные этой ВМ пока недоступны.</p>}
    </section>
  )
}
