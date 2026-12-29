import { GlassSelect } from './GlassSelect'
import type { ProjectOrder } from '../../utils/shared/projectGroups'

export function ProjectOrderSelect({ order, onChange }: { order: ProjectOrder; onChange: (order: ProjectOrder) => void }) {
  return (
    <GlassSelect label="Сортировка по проектам" value={order}
      options={[
        { value: 'asc', label: 'По проекту ↑' },
        { value: 'desc', label: 'По проекту ↓' },
      ]}
      onChange={value => onChange(value === 'desc' ? 'desc' : 'asc')} />
  )
}
