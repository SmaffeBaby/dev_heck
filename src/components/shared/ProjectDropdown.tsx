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
  sidebar?: boolean
  onClear?: () => void
}

export function ProjectDropdown<T extends ProjectOption>({ label, options, renderOption, sidebar, onClear }: ProjectDropdownProps<T>) {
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
    <div ref={dropdown} className={`project-dropdown${sidebar ? ' sidebar-projects' : ''}`}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.preventDefault()
          close(true)
        }
      }}>
      <button ref={trigger} className="project-dropdown-trigger" type="button" aria-label={sidebar ? label : `Проект: ${label}`}
        aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => open ? close() : setOpen(true)}>
        {!sidebar && <span>{label}</span>}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div id={panelId} className="project-dropdown-panel">
          <label className="project-dropdown-search">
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
