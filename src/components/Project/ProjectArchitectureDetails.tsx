import { ArrowDownLeft, ArrowUpRight, X } from 'lucide-react'
import type { ArchitectureServiceDefinition } from '../../types/shared/projectArchitecture'
import { architectureEdgeLabels } from '../../utils/Project/projectArchitecture'
import type { ArchitectureEdge, ArchitectureMode } from '../../utils/Project/projectArchitecture'

export function ProjectArchitectureDetails({ name, caption, mode, definitions, edges, onSelect, onClose }: {
  name: string
  caption: string
  mode: ArchitectureMode
  definitions: ArchitectureServiceDefinition[]
  edges: ArchitectureEdge[]
  onSelect: (id: string) => void
  onClose: () => void
}) {
  return (
    <div className="architecture-inspector">
      <div className="architecture-inspector-title">
        <h3>{name}{mode === 'folders' ? '/' : ''}</h3>
        <button type="button" className="architecture-tool" aria-label="Закрыть сведения об узле" onClick={onClose}><X size={16} /></button>
      </div>
      {caption && <p>{caption}</p>}
      {definitions.length > 0 && (
        <div className="architecture-definitions" aria-label="Конфигурации сервиса">
          {definitions.map(definition => {
            const details = [
              ['Образ', definition.image],
              ['Контекст сборки', definition.buildContext],
              ['Dockerfile', definition.dockerfile],
              ['Этап сборки', definition.buildTarget],
              ['Публикация портов', definition.ports.join(', ')],
              ['Внутренние порты', definition.exposedPorts?.join(', ')],
              ['Сети', definition.networks.join(', ')],
              ['Профили', definition.profiles.join(', ')],
            ].filter(([, value]) => value)
            return (
              <div key={definition.source} className="architecture-definition">
                <h4><code>{definition.source}</code></h4>
                {details.length > 0 && <dl>
                  {details.map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>
                  ))}
                </dl>}
              </div>
            )
          })}
        </div>
      )}
      {edges.length > 0 && (
        <ul className="architecture-inspector-edges" aria-label="Связи узла">
          {edges.map(edge => {
            const outgoing = edge.from === name
            const other = outgoing ? edge.to : edge.from
            const Direction = outgoing ? ArrowUpRight : ArrowDownLeft
            return (
              <li key={JSON.stringify([edge.from, edge.to, edge.kind])}>
                <span className="architecture-edge-direction"><Direction size={14} aria-hidden="true" />{outgoing ? 'Исходящая' : 'Входящая'}</span>
                <button type="button" className="architecture-edge-node" onClick={() => onSelect(other)}>{other}</button>
                <span>{architectureEdgeLabels[edge.kind]}</span>
                {mode === 'services' && <div className="architecture-edge-evidence">
                  {edge.evidence.map(({ source, detail }) => (
                    <span key={JSON.stringify([source, detail])}>{detail && <b>{detail}</b>}<code>{source}</code></span>
                  ))}
                </div>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
