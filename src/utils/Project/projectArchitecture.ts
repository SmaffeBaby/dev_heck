import type { ProjectArchitecture } from '../../types/shared/projectArchitecture'

type Connection = ProjectArchitecture['connections'][number]
export type ArchitectureMode = 'services' | 'folders'
export type ArchitectureEdge = Pick<Connection, 'from' | 'to'> & {
  kind: Connection['kind'] | 'folder'
  evidence: Array<Pick<Connection, 'source' | 'detail'>>
}
type Node = { label: string; caption: string; ports?: string; type: 'service' | 'folder' | 'application' }

export const architectureEdgeLabels: Record<ArchitectureEdge['kind'], string> = {
  api: 'Запрос к API',
  serverFunction: 'Серверные функции TanStack Start',
  proxy: 'Проксирование',
  dependency: 'Зависимость запуска',
  static: 'Загрузка страницы',
  folder: 'Вложенная папка',
}

export const architectureNodeSize = { width: 212, height: 76 }
const columnGap = 76
const rowGap = 32
const padding = 36

export function architectureDefinitions(data: ProjectArchitecture, name: string) {
  const definitions = data.serviceDetails?.[name]
  return Array.isArray(definitions) ? definitions : []
}

function serviceCaption(name: string, definitions: NonNullable<ProjectArchitecture['serviceDetails']>[string]) {
  const image = definitions.map(definition => definition.image).filter(Boolean).join(' ')
  const role = name.toLowerCase()
  if (/(?:^|[_.-])(?:frontend|web|client)(?:$|[_.-])/.test(role)) return 'Веб-интерфейс'
  if (/(?:^|[_.-])(?:backend|server)(?:$|[_.-])/.test(role)) return 'Сервер приложения'
  if (role === 'app') return 'Приложение'
  if (/postgres-meta/.test(image)) return 'Метаданные PostgreSQL'
  if (/postgres|mysql|mariadb|mongo/.test(image) || /^(db|database)$/.test(role)) return 'База данных'
  if (/redis|valkey/.test(image)) return 'Кеш и хранилище'
  if (/rabbitmq|kafka|nats/.test(image)) return 'Брокер сообщений'
  if (/caddy|haproxy|nginx|envoy|(?:\/|^)kong:/.test(image) || /(?:gateway|proxy|^tls$)/.test(role)) return 'Прокси и маршрутизация'
  if (/gotrue/.test(image)) return 'Аутентификация'
  if (/supabase\/studio/.test(image)) return 'Консоль Supabase'
  if (definitions.some(definition => definition.profiles.includes('development'))) return 'Режим разработки'
  return 'Docker Compose'
}

export function layoutProjectArchitecture(data: ProjectArchitecture, mode: ArchitectureMode) {
  const edges: ArchitectureEdge[] = []
  const nodes = new Map<string, Node>()
  if (mode === 'folders') {
    const paths = new Set(data.folders.map(folder => folder.path))
    for (const { path, description } of data.folders) {
      nodes.set(path, { label: path.split('/').at(-1) ?? path, caption: description ?? path, type: 'folder' })
      const parent = path.substring(0, path.lastIndexOf('/'))
      if (paths.has(parent)) edges.push({ from: parent, to: path, kind: 'folder', evidence: [{ source: path }] })
    }
  } else {
    const groups = new Map<string, ArchitectureEdge>()
    for (const { from, to, kind, source, detail } of data.connections) {
      const key = JSON.stringify([from, to, kind])
      const edge = groups.get(key) ?? { from, to, kind, evidence: [] }
      if (!edge.evidence.some(item => item.source === source && item.detail === detail)) edge.evidence.push({ source, detail })
      groups.set(key, edge)
    }
    edges.push(...groups.values())
    const services = new Set(data.services)
    for (const name of new Set([...edges.flatMap(edge => [edge.from, edge.to]), ...services])) {
      const definitions = architectureDefinitions(data, name)
      const ports = [...new Set(definitions.flatMap(definition => definition.ports))]
      const service = services.has(name)
      nodes.set(name, {
        label: name,
        caption: service ? serviceCaption(name, definitions)
          : edges.some(edge => edge.from === name && edge.kind === 'proxy') ? 'Обратный прокси' : '',
        type: service ? 'service' : 'application',
        ports: ports.length > 2 ? ports.slice(0, 2).join(', ') + ` +${ports.length - 2}` : ports.join(', '),
      })
    }
  }

  const outgoing = new Map<string, Set<string>>()
  const incoming = new Map<string, number>([...nodes.keys()].map(id => [id, 0]))
  for (const { from, to } of edges) {
    const targets = outgoing.get(from) ?? new Set<string>()
    if (from === to || targets.has(to)) continue
    outgoing.set(from, targets.add(to))
    incoming.set(to, (incoming.get(to) ?? 0) + 1)
  }

  const ranks = new Map<string, number>()
  const ready = [...nodes.keys()].filter(id => !incoming.get(id) && outgoing.has(id))
  for (const id of ready) {
    const nextRank = (ranks.get(id) ?? 0) + 1
    ranks.set(id, nextRank - 1)
    for (const target of outgoing.get(id) ?? []) {
      const remaining = (incoming.get(target) ?? 1) - 1
      incoming.set(target, remaining)
      ranks.set(target, Math.max(ranks.get(target) ?? 0, nextRank))
      if (remaining === 0) ready.push(target)
    }
  }

  const columns = new Map<number, string[]>()
  for (const [id, rank] of [...ranks].sort((a, b) => a[1] - b[1])) {
    const column = columns.get(rank) ?? []
    column.push(id)
    columns.set(rank, column)
  }

  const unplaced = [...nodes.keys()].filter(id => !ranks.has(id))
  const extraColumns = Math.min(4, Math.ceil(unplaced.length / 4))
  const firstFreeRow = Math.max(0, ...[...columns.values()].map(column => column.length))
  const positioned = new Map<string, Node & { x: number; y: number }>()
  function place(id: string, column: number, row: number) {
    const node = nodes.get(id)
    if (node) positioned.set(id, {
      ...node,
      x: padding + column * (architectureNodeSize.width + columnGap),
      y: padding + row * (architectureNodeSize.height + rowGap),
    })
  }
  for (const [rank, ids] of columns) {
    ids.forEach((id, row) => place(id, rank, row))
  }
  unplaced.forEach((id, index) => place(id, index % extraColumns, firstFreeRow + Math.floor(index / extraColumns)))

  const boxes = [...positioned.values()]
  return {
    nodes: positioned,
    edges,
    width: Math.max(0, ...boxes.map(box => box.x + architectureNodeSize.width + padding)),
    height: Math.max(0, ...boxes.map(box => box.y + architectureNodeSize.height + padding)),
  }
}

export function architectureEdgePath(from: { x: number; y: number }, to: { x: number; y: number }, rowOffset: number) {
  const forwards = from.x <= to.x
  const sameColumn = from.x === to.x
  const startX = from.x + (forwards ? architectureNodeSize.width : 0)
  const endX = to.x + (sameColumn || !forwards ? architectureNodeSize.width : 0)
  const startY = from.y + architectureNodeSize.height / 2 + rowOffset
  const endY = to.y + architectureNodeSize.height / 2 + rowOffset
  const bend = sameColumn ? startX + 24 + rowOffset : startX + (forwards ? 1 : -1) * (columnGap / 2 + rowOffset)
  // Route long jumps through the space above the destination row so cards never cover the connector.
  if (Math.abs(to.x - from.x) > architectureNodeSize.width + columnGap) {
    const lane = Math.max(10, to.y - rowGap / 2 + rowOffset)
    const approach = endX + (forwards ? -1 : 1) * (columnGap / 3)
    return `M ${startX} ${startY} H ${bend} V ${lane} H ${approach} V ${endY} H ${endX}`
  }
  return `M ${startX} ${startY} H ${bend} V ${endY} H ${endX}`
}
