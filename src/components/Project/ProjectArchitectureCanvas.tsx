import { GlassLayer } from '../liquid-glass/glass-layer'
import { GlassSelect } from '../shared/GlassSelect'
import { Box, Filter, Folder, Maximize, Minus, Plus, Search, Workflow, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'
import type { ProjectArchitecture } from '../../types/shared/projectArchitecture'
import { architectureDefinitions, architectureEdgePath, architectureNodeSize, layoutProjectArchitecture } from '../../utils/Project/projectArchitecture'
import type { ArchitectureMode } from '../../utils/Project/projectArchitecture'
import { ProjectArchitectureDetails } from './ProjectArchitectureDetails'

const minZoom = 0.18
const maxZoom = 1.65
const { width: nodeWidth, height: nodeHeight } = architectureNodeSize
const nodeIcons = { service: Box, folder: Folder, application: Workflow }

type Camera = { x: number; y: number; zoom: number }

export function ProjectArchitectureCanvas({ data, mode, onModeChange }: {
  data: ProjectArchitecture
  mode: ArchitectureMode
  onModeChange: (mode: ArchitectureMode) => void
}) {
  const { nodes, edges, width, height } = useMemo(() => layoutProjectArchitecture(data, mode), [data, mode])
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; camera: Camera } | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [customCamera, setCamera] = useState<Camera | null>(null)
  const [dragging, setDragging] = useState(false)
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string>()
  const [edgeFilter, setEdgeFilter] = useState('all')
  const arrowId = useId()
  const activeArrowId = useId()
  const searchResultsId = useId()
  const graphNodes = [...nodes]
  const term = search.trim().toLocaleLowerCase()
  const matches = term ? graphNodes.filter(([id, node]) =>
    [id, node.caption, node.ports, ...(mode === 'services' ? architectureDefinitions(data, id).flatMap(item => [item.source, item.image]) : [])]
      .some(value => value?.toLocaleLowerCase().includes(term))) : []
  const highlighted = new Set(matches.map(([id]) => id))
  const selected = selectedId ? nodes.get(selectedId) : undefined
  const visibleEdges = edges.filter(edge => edgeFilter === 'all' || (edgeFilter === 'startup' ? edge.kind === 'dependency' : edge.kind !== 'dependency'))
  const relatedEdges = visibleEdges.filter(edge => edge.from === selectedId || edge.to === selectedId)
  const fitZoom = width && height ? Math.min(1, size.width / width, size.height / height) : 1
  const zoom = Math.max(0.65, fitZoom)
  const fitted = {
    x: Math.max(0, (size.width - width * zoom) / 2),
    y: Math.max(0, (size.height - height * zoom) / 2),
    zoom,
  }
  const camera = customCamera ?? fitted

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const resize = new ResizeObserver(([entry]) => {
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    resize.observe(element)
    return () => resize.disconnect()
  }, [])

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    function onWheel(event: WheelEvent) {
      if (!(event.ctrlKey || event.metaKey) || !element) return
      event.preventDefault()
      const bounds = element.getBoundingClientRect()
      setCamera(previous => zoomAt(previous ?? fitted, Math.exp(-event.deltaY * 0.012),
        event.clientX - bounds.left, event.clientY - bounds.top))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [fitted.x, fitted.y, fitted.zoom])

  function zoomAt(previous: Camera, factor: number, x: number, y: number): Camera {
    const nextZoom = Math.min(maxZoom, Math.max(minZoom, previous.zoom * factor))
    const ratio = nextZoom / previous.zoom
    return { x: x - (x - previous.x) * ratio, y: y - (y - previous.y) * ratio, zoom: nextZoom }
  }

  function zoomBy(factor: number) {
    setCamera(previous => zoomAt(previous ?? fitted, factor, size.width / 2, size.height / 2))
  }

  function fit() {
    setCamera({ x: (size.width - width * fitZoom) / 2, y: (size.height - height * fitZoom) / 2, zoom: fitZoom })
  }

  function center(x: number, y: number, nextZoom = camera.zoom) {
    setCamera({ x: size.width / 2 - x * nextZoom, y: size.height / 2 - y * nextZoom, zoom: nextZoom })
  }

  function showNode(id: string) {
    const node = nodes.get(id)
    if (!node) return
    center(node.x + nodeWidth / 2, node.y + nodeHeight / 2, Math.max(0.9, camera.zoom))
    setSelectedId(id)
    setSearchOpen(false)
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest('button') || !nodes.size) return
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera }
    setDragging(true)
    setSearchOpen(false)
  }

  function movePan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (start?.id !== event.pointerId) return
    setCamera({ x: start.camera.x + event.clientX - start.x, y: start.camera.y + event.clientY - start.y, zoom: start.camera.zoom })
  }

  function endPan(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    setDragging(false)
  }

  function onViewportKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || !nodes.size) return
    const offset = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }
    const step = offset[event.key as keyof typeof offset]
    if (step) setCamera({ x: camera.x + step[0], y: camera.y + step[1], zoom: camera.zoom })
    else if (event.key === '+' || event.key === '=') zoomBy(1.2)
    else if (event.key === '-') zoomBy(1 / 1.2)
    else if (event.key === '0') fit()
    else if (event.key === 'Escape') setSelectedId(undefined)
    else return
    event.preventDefault()
  }

  return (
    <div className="architecture-diagram">
      <div className="architecture-toolbar">
        <div className="architecture-mode">
          {mode === 'folders' ? <Folder size={15} /> : <Workflow size={15} />}
          <GlassSelect label="Что показать на схеме" value={mode}
            options={[
              { value: 'services', label: 'Сервисы и связи' },
              { value: 'folders', label: 'Папки проекта' },
            ]}
            onChange={value => onModeChange(value === 'folders' ? 'folders' : 'services')} />
        </div>
        <div className="architecture-search" data-glass-host="">
          <GlassLayer surface="frosted" swell={false} />
          <Search size={15} aria-hidden="true" />
          <input
            aria-label="Найти узел на схеме"
            aria-controls={searchOpen && term ? searchResultsId : undefined}
            placeholder={mode === 'folders' ? 'Найти папку…' : 'Найти узел…'}
            value={search}
            onChange={event => { setSearch(event.target.value); setSearchOpen(true) }}
            onFocus={() => setSearchOpen(true)}
            onBlur={event => {
              if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) setSearchOpen(false)
            }}
            onKeyDown={event => {
              if (event.key === 'Escape') setSearchOpen(false)
              if (event.key === 'Enter' && matches[0]) showNode(matches[0][0])
            }}
          />
          {search && <button type="button" className="architecture-tool" aria-label="Очистить поиск" onClick={() => { setSearch(''); setSearchOpen(false) }}><X size={14} /></button>}
          {searchOpen && term && (
            <ul id={searchResultsId} className="architecture-results" aria-label="Результаты поиска">
              {matches.length ? matches.map(([id]) => (
                <li key={id}><button type="button" onClick={() => showNode(id)}>{id}{mode === 'folders' ? '/' : ''}</button></li>
              )) : <li className="architecture-no-results">Ничего не найдено</li>}
            </ul>
          )}
        </div>
        {mode === 'services' && edges.some(edge => edge.kind === 'dependency') && edges.some(edge => edge.kind !== 'dependency') && (
          <div className="architecture-mode">
            <Filter size={14} aria-hidden="true" />
            <GlassSelect label="Тип связей" value={edgeFilter}
              options={[
                { value: 'all', label: 'Все связи' },
                { value: 'traffic', label: 'Взаимодействия' },
                { value: 'startup', label: 'Зависимости запуска' },
              ]}
              onChange={setEdgeFilter} />
          </div>
        )}
        <div className="architecture-tools" aria-label="Масштаб схемы">
          <button type="button" className="architecture-tool" onClick={() => zoomBy(1 / 1.2)} aria-label="Уменьшить" disabled={!nodes.size || camera.zoom <= minZoom}><Minus size={16} /></button>
          <span>{Math.round(camera.zoom * 100)}%</span>
          <button type="button" className="architecture-tool" onClick={() => zoomBy(1.2)} aria-label="Увеличить" disabled={!nodes.size || camera.zoom >= maxZoom}><Plus size={16} /></button>
          <button type="button" className="architecture-tool architecture-fit" onClick={fit} disabled={!nodes.size} aria-label="Показать всю схему" title="Показать всю схему"><Maximize size={15} /></button>
        </div>
      </div>
      <div className="architecture-stage">
        <div
          className="architecture-viewport"
          data-dragging={dragging}
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label={mode === 'folders' ? 'Схема папок проекта' : 'Схема сервисов и связей'}
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onLostPointerCapture={endPan}
          onKeyDown={onViewportKey}
        >
          {!nodes.size && <p className="architecture-empty dash-muted">{mode === 'folders' ? 'Папки проекта не найдены.' : 'Сервисы и связи не удалось определить по доступным файлам.'}</p>}
          <div className="architecture-world" style={{ width, height, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}>
            <svg className="architecture-edges" width={width} height={height} aria-hidden="true">
              <defs>
                <marker id={arrowId} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L7 4L1 7" /></marker>
                <marker id={activeArrowId} className="architecture-arrow-active" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L7 4L1 7" /></marker>
              </defs>
              {visibleEdges.map((edge, index) => {
                const from = nodes.get(edge.from)
                const to = nodes.get(edge.to)
                if (!from || !to || edge.from === edge.to) return null
                const active = edge.from === selectedId || edge.to === selectedId
                return <path key={JSON.stringify([edge.from, edge.to, edge.kind])} className="architecture-edge" data-kind={edge.kind} data-active={active}
                  d={architectureEdgePath(from, to, (index % 3 - 1) * 4 + (edge.kind === 'dependency' ? 8 : -4))} markerEnd={`url(#${active ? activeArrowId : arrowId})`} />
              })}
            </svg>
            {graphNodes.map(([id, node]) => {
              const Icon = nodeIcons[node.type]
              return (
                <button key={id} type="button" className="architecture-node" data-type={node.type}
                  aria-pressed={id === selectedId} data-matching={highlighted.has(id)}
                  title={mode === 'folders' ? id + '/' : id} style={{ left: node.x, top: node.y, width: nodeWidth, height: nodeHeight }}
                  onClick={() => setSelectedId(current => current === id ? undefined : id)}>
                  <span className="architecture-node-icon"><Icon size={16} aria-hidden="true" /></span>
                  <span className="architecture-node-text">
                    <strong>{node.label}</strong>
                    {node.caption && <small>{node.caption}</small>}
                    {node.ports && <code>{node.ports}</code>}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
        {nodes.size > 1 && (
          <button type="button" className="architecture-minimap" aria-label="Мини-карта схемы" title="Перейти к области схемы"
            onClick={event => {
              if (!event.detail) return fit()
              const bounds = event.currentTarget.getBoundingClientRect()
              center((event.clientX - bounds.left) * width / bounds.width, (event.clientY - bounds.top) * height / bounds.height)
            }}>
            <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
              <rect className="architecture-map-view" x={-camera.x / camera.zoom} y={-camera.y / camera.zoom}
                width={size.width / camera.zoom} height={size.height / camera.zoom} />
              {graphNodes.map(([id, node]) => (
                <rect key={id} className="architecture-map-node" data-active={id === selectedId} x={node.x} y={node.y} width={nodeWidth} height={nodeHeight} rx={8} />
              ))}
            </svg>
          </button>
        )}
      </div>
      <div className="architecture-footer">
        {mode === 'services' ? (
          <div className="architecture-legend" aria-label="Условные обозначения">
            <span><i /> Взаимодействие</span><span><i className="architecture-legend-dashed" /> Зависимость запуска</span>
          </div>
        ) : <span>Назначение папок определяется по их именам.</span>}
        {data.partial && <span>Данные собраны частично</span>}
      </div>
      {selected && selectedId && (
        <ProjectArchitectureDetails name={selectedId} caption={selected.caption} mode={mode}
          definitions={mode === 'services' ? architectureDefinitions(data, selectedId) : []}
          edges={relatedEdges} onSelect={showNode} onClose={() => setSelectedId(undefined)} />
      )}
    </div>
  )
}
