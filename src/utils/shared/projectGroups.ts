export type ProjectOrder = 'asc' | 'desc'

export function groupByProject<T>(items: T[], identify: (item: T) => { id: string; label: string }, order: ProjectOrder) {
  const groups = new Map<string, { id: string; label: string; items: T[] }>()
  for (const item of items) {
    const { id, label } = identify(item)
    const group = groups.get(id)
    if (group) group.items.push(item)
    else groups.set(id, { id, label, items: [item] })
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label, 'ru', { sensitivity: 'base' }) * (order === 'asc' ? 1 : -1))
}
