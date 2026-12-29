import { GlassLayer } from '../liquid-glass/glass-layer'
import { GlassButton } from '../liquid-glass/glass-button'
import { ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

export interface ProjectOption {
  id: string
  label: string
  description?: string
}

function normalize(value: string) {
  return value.trim().toLocaleLowerCase('ru').replace(/[-_\s]+/g, ' ')
}

interface ProjectDropdownProps<T extends ProjectOption> {
  label: string
  options: T[]
  renderOption: (option: T, close: () => void) => ReactNode
  onClear?: () => void
}

export function ProjectDropdown<T extends ProjectOption>({ label, options, renderOption, onClear }: ProjectDropdownProps<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const dropdown = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const panelId = useId()
  const search = normalize(query)
  const visible = options.filter(option => normalize(option.label).includes(search))

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !dropdown.current?.contains(event.target)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function close(returnFocus = false) {
    setOpen(false)
    setQuery('')
    if (returnFocus) trigger.current?.focus()
  }

  return (
    <div ref={dropdown} className="project-dropdown"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.preventDefault()
          close(true)
        }
      }}>
      <GlassButton size="sm" pull={false} ref={trigger} className="project-dropdown-trigger" type="button" aria-label={`Проект: ${label}`}
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => open ? close() : setOpen(true)}>
        <span>{label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </GlassButton>
      {open && (
        <div id={panelId} className="project-dropdown-panel" data-glass-host="">
          <GlassLayer surface="frosted" swell={false} />
          <label className="project-dropdown-search" data-glass-host="">
            <GlassLayer surface="frosted" swell={false} />
            <Search size={16} aria-hidden="true" />
            <input ref={input} type="search" aria-label="Поиск проекта" placeholder="Поиск проекта" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <ul className="project-dropdown-options">
            {onClear && <li><button type="button" onClick={() => { onClear(); close(true) }}>Все проекты</button></li>}
            {visible.map(option => <li key={option.id}>{renderOption(option, () => close(true))}</li>)}
          </ul>
          {!visible.length && <p className="project-dropdown-empty" role="status">{search ? 'Проекты не найдены.' : 'Нет доступных проектов.'}</p>}
        </div>
      )}
    </div>
  )
}
