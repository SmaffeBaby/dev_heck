import type { ProjectOrder } from '../../utils/shared/projectGroups'

export function ProjectOrderSelect({ order, onChange }: { order: ProjectOrder; onChange: (order: ProjectOrder) => void }) {
  return (
    <select className="project-order-select" aria-label="Сортировка по проектам" value={order} onChange={event => onChange(event.target.value === 'desc' ? 'desc' : 'asc')}>
      <option value="asc">По проекту ↑</option>
      <option value="desc">По проекту ↓</option>
    </select>
  )
}
