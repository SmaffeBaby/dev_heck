import { ProjectDropdown, type ProjectOption } from './ProjectDropdown'

export function ProjectFilter({ options, selected, onChange }: { options: ProjectOption[]; selected: string; onChange: (id: string) => void }) {
  const label = options.find(option => option.id === selected)?.label ?? 'Все проекты'
  return (
    <ProjectDropdown label={label} options={options} onClear={() => onChange('')} renderOption={(option, close) => (
      <button type="button" aria-pressed={option.id === selected} onClick={() => { onChange(option.id); close() }}>{option.label}</button>
    )} />
  )
}
