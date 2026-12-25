import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, Cpu, HardDrive, MemoryStick, Server } from 'lucide-react'
import type { Host } from '../../types/shared/inventory'
import { cpuFrequency, cpuUsage } from '../../utils/shared/cpu'
import { bytes } from '../../utils/shared/formatBytes'
import { MeterDial } from './MeterDial'

const diskColor = '#547bf1'

function MachineMetric({ label, used, total, color, value, detail }: {
  label: ReactNode
  used: number | null
  total: number
  color: string
  value: string
  detail: string
}) {
  return (
    <div className="machine-resource">
      <span className="machine-resource-label">{label}</span>
      <MeterDial used={used} total={total} color={color} />
      <div className="machine-resource-value"><strong>{value}</strong><span>{detail}</span></div>
    </div>
  )
}

export function VirtualMachineCard({ host }: { host: Host }) {
  const [open, setOpen] = useState(true)
  const id = useId()
  const disk = host.disks.find(volume => volume.path === '/')
  const { memory, cpuInfo, cpuPercent } = host
  const hasData = disk || memory || host.available || host.disks.length > 0

  return (
    <section className="machine-card machine-overview" data-open={open}>
      <button type="button" className="machine-header" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>
        <span className="machine-icon"><Server size={18} aria-hidden="true" /></span>
        <span className="machine-identity">
          <strong>{host.hostname}</strong>
          <span>{host.label}</span>
        </span>
        <span className={`connection ${host.available ? 'is-online' : ''}`}>
          <span />{host.available ? 'Работает' : 'Недоступна'}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      <div className="machine-clip" id={id} inert={!open} aria-hidden={!open}>
        <div>
          {hasData && (
            <div className="machine-resources">
              {disk && (
                <MachineMetric label={<><HardDrive size={15} /> Системный том <code>/</code></>}
                  used={disk.usedBytes} total={disk.totalBytes} color={diskColor}
                  value={`${bytes(disk.usedBytes)} из ${bytes(disk.totalBytes)}`}
                  detail={`Свободно ${bytes(disk.freeBytes)}`} />
              )}
              {memory && (
                <MachineMetric label={<><MemoryStick size={15} /> RAM ВМ</>}
                  used={memory.usedBytes} total={memory.totalBytes} color="#19ae96"
                  value={`${bytes(memory.usedBytes)} из ${bytes(memory.totalBytes)}`}
                  detail={`Свободно ${bytes(Math.max(0, memory.totalBytes - memory.usedBytes))}`} />
              )}
              {host.available && (
                <MachineMetric label={<><Cpu size={15} /> Загрузка CPU</>}
                  used={cpuPercent} total={100} color="#a277e4"
                  value={cpuInfo?.cores ? cpuUsage(cpuInfo.cores, cpuPercent) : 'Число ядер недоступно'}
                  detail={cpuFrequency(cpuInfo)} />
              )}
            </div>
          )}
          {(host.disks.length > 1 || (!disk && host.disks.length > 0)) && (
            <details className="volume-details">
              <summary>Все тома <ChevronDown size={14} /></summary>
              {host.disks.map(volume => (
                <div className="volume-row" key={volume.path}>
                  <MeterDial used={volume.usedBytes} total={volume.totalBytes} color={diskColor} />
                  <code>{volume.path}</code>
                  <span>{bytes(volume.freeBytes)} из {bytes(volume.totalBytes)} свободно</span>
                </div>
              ))}
            </details>
          )}
          {!host.available && <p className="machine-message">Данные этой ВМ пока недоступны.</p>}
        </div>
      </div>
    </section>
  )
}
