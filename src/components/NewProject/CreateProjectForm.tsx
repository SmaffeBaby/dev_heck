import { GlassInput } from '../liquid-glass/glass-input'
import { GlassButton } from '../liquid-glass/glass-button'
import { Plus } from 'lucide-react'
import { createProjectErrors, type CreateProjectError } from '../../utils/NewProject/createProjectErrors'
import { projectNamePattern } from '../../utils/shared/projectName'

export function CreateProjectForm({ error, name }: { error?: CreateProjectError; name?: string }) {
  return (
    <form method="post" action="/projects/new" className="project-info-card create-project-form">
      {error && <p className="dash-alert" role="alert">{createProjectErrors[error]}</p>}
      <label htmlFor="project-name">Название каталога</label>
      <GlassInput className="app-field w-full" clearable={false} id="project-name" name="name" type="text" placeholder="my-project" defaultValue={name} autoComplete="off" autoCapitalize="none" minLength={2} maxLength={48} pattern={projectNamePattern} aria-describedby="project-name-hint" aria-invalid={error === 'invalid' || error === 'exists' || error === 'addressTaken' || undefined} required />
      <p className="dash-muted" id="project-name-hint">Строчные латинские буквы, цифры, дефис и подчёркивание. Начните с буквы.</p>
      <p className="dash-muted">В каталоге <code>~/dev-projects</code> появится <code>index.html</code>, и панель запустит контейнер Nginx. Публичный адрес можно подключить на вкладке «Публикация».</p>
      <GlassButton material="tinted" size="sm" className="project-primary" type="submit"><Plus size={16} /> Создать проект</GlassButton>
    </form>
  )
}
