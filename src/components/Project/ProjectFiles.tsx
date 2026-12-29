import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { useBlocker } from '@tanstack/react-router'
import { ChevronRight, FileText, Folder, RefreshCw, Save } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { Environment } from '../../types/shared/inventory'

const ProjectFileEditor = lazy(() => import('./ProjectFileEditor'))

interface FileEntry {
  name: string
  kind: 'directory' | 'file'
}

interface OpenFile {
  path: string
  content: string
  revision: string
  writable: boolean
}

function fileUrl(endpoint: string, action: 'list' | 'read', path: string) {
  return `${endpoint}?${new URLSearchParams({ action, path })}`
}

async function fileRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...options })
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'Не удалось получить ответ от сервера.'
}

interface DirectoryProps {
  endpoint: string
  path: string
  selected?: string
  busy: boolean
  onOpen: (path: string) => void
}

function FileDirectory({ endpoint, path, selected, busy, onOpen }: DirectoryProps) {
  const [entries, setEntries] = useState<FileEntry[]>()
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void fileRequest<FileEntry[]>(fileUrl(endpoint, 'list', path), { signal: controller.signal }).then(setEntries).catch(failure => {
      if (!controller.signal.aborted) setError(errorMessage(failure))
    })
    return () => controller.abort()
  }, [endpoint, path, attempt])

  if (error) return <div className="file-browser-message" role="alert">{error} <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={() => {
    setError('')
    setAttempt(value => value + 1)
  }}>Повторить</GlassButton></div>
  if (!entries) return <p className="file-browser-message" role="status">Загружаем файлы…</p>
  if (!entries.length) return <p className="file-browser-message">Папка пуста.</p>

  return (
    <ul className="file-browser-list">
      {entries.map(entry => {
        const child = path ? `${path}/${entry.name}` : entry.name
        return (
          <li key={entry.name}>
            {entry.kind === 'directory' ? (
              <FileFolder endpoint={endpoint} path={child} name={entry.name} selected={selected} busy={busy} onOpen={onOpen} />
            ) : (
              <button type="button" className="file-browser-entry" title={entry.name} disabled={busy}
                aria-current={selected === child ? 'true' : undefined} onClick={() => onOpen(child)}>
                <FileText size={15} /><span>{entry.name}</span>
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function FileFolder({ name, ...props }: DirectoryProps & { name: string }) {
  const [visited, setVisited] = useState(false)
  return (
    <details className="file-browser-folder" onToggle={event => {
      if (event.currentTarget.open) setVisited(true)
    }}>
      <summary className="file-browser-entry" title={name}><ChevronRight size={14} /><Folder size={15} /><span>{name}</span></summary>
      {visited && <FileDirectory {...props} />}
    </details>
  )
}

export function ProjectFiles({ environment, name }: { environment: Environment; name: string }) {
  const endpoint = `/project-files/${encodeURIComponent(environment)}/${encodeURIComponent(name)}`
  const [file, setFile] = useState<OpenFile>()
  const [editorVersion, setEditorVersion] = useState(0)
  const [draft, setDraft] = useState('')
  const [opening, setOpening] = useState(false)
  const [saving, setSaving] = useState(false)
  const [showWhitespace, setShowWhitespace] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const dirty = file !== undefined && draft !== file.content
  const confirmDiscard = () => window.confirm('Закрыть файл без сохранения изменений?')
  useBlocker({
    shouldBlockFn: () => saving || (dirty && !confirmDiscard()),
    enableBeforeUnload: dirty || saving,
  })

  async function open(path: string, reload = false) {
    if (pending.current || (!reload && path === file?.path) || (dirty && !confirmDiscard())) return
    pending.current = true
    setOpening(true)
    setError('')
    try {
      const loaded = await fileRequest<Omit<OpenFile, 'path'>>(fileUrl(endpoint, 'read', path))
      setFile({ path, ...loaded })
      setDraft(loaded.content)
      setEditorVersion(version => version + 1)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      pending.current = false
      setOpening(false)
    }
  }

  async function save() {
    if (!file?.writable || !dirty || pending.current) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      const { revision } = await fileRequest<Pick<OpenFile, 'revision'>>(fileUrl(endpoint, 'read', file.path), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft, revision: file.revision }),
      })
      setFile({ ...file, revision, content: draft })
      toast.success('Файл сохранён.')
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <section className="projects-panel file-browser" aria-label="Файлы проекта">
      <aside className="file-browser-sidebar" aria-label="Дерево файлов">
        <h2>{name}</h2>
        <div className="file-browser-tree">
          <FileDirectory endpoint={endpoint} path="" selected={file?.path} busy={opening || saving} onOpen={path => void open(path)} />
        </div>
      </aside>
      <div className="file-browser-main">
        <div className="file-browser-toolbar">
          <code>{file?.path ?? 'Файлы проекта'}</code>
          {file && <div className="file-browser-actions">
            <GlassSwitch size="sm" label="Пробелы и переносы" checked={showWhitespace} onChange={setShowWhitespace} />
            <GlassButton size="sm" pull={false} type="button" className="refresh-button" title="Загрузить файл с сервера заново" aria-label="Перечитать файл" disabled={saving || opening} onClick={() => void open(file.path, true)}><RefreshCw size={15} /></GlassButton>
            {file.writable
              ? <GlassButton material="tinted" size="sm" type="button" className="project-primary" disabled={!dirty || saving || opening} onClick={() => void save()}><Save size={16} /> {saving ? 'Сохраняем…' : 'Сохранить'}</GlassButton>
              : <span className="dash-muted">Только чтение</span>}
          </div>}
        </div>
        {opening && <p className="file-browser-message" role="status">Открываем файл…</p>}
        {error && <p className="file-browser-message file-browser-error" role="alert">{error}</p>}
        {file ? (
          <div className="file-browser-editor">
            <Suspense fallback={<p className="file-browser-message" role="status">Загружаем редактор…</p>}>
              <ProjectFileEditor key={editorVersion} path={file.path} content={file.content} readOnly={!file.writable || opening || saving}
                showWhitespace={showWhitespace} onChange={content => setDraft(content)} onSave={() => void save()} />
            </Suspense>
          </div>
        ) : !opening && <p className="file-browser-message">Выберите текстовый файл в дереве проекта.</p>}
      </div>
    </section>
  )
}
