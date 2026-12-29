import { GlassInput } from '../liquid-glass/glass-input'
import { GlassDialog } from '../shared/GlassDialog'
import { GlassButton } from '../liquid-glass/glass-button'
import { Trash2 } from 'lucide-react'
import { useDeleteProjectDialog } from '../../composables/Project/useDeleteProjectDialog'

export function DeleteProjectDialog({ name }: { name: string }) {
  const { dialog, confirmation, setConfirmation, open, close, canDelete } = useDeleteProjectDialog(name)

  return (
    <>
      <GlassButton size="sm" pull={false} type="button" className="project-delete-button" onClick={open}>
        <Trash2 size={16} /> Удалить проект
      </GlassButton>
      <GlassDialog ref={dialog} className="project-delete-dialog" aria-labelledby="delete-project-title" aria-describedby="delete-project-description">
        <form method="post" action={`/project-delete/${name}`}>
          <h2 id="delete-project-title">Удаление проекта</h2>
          <p id="delete-project-description">Каталог проекта <strong>{name}</strong> будет перемещён в <code>~/dev-projects/.trash</code>. Чтобы подтвердить удаление, введите название проекта целиком.</p>
          <label htmlFor="delete-project-confirmation">Название проекта</label>
          <GlassInput className="app-field w-full" clearable={false} id="delete-project-confirmation" name="confirmation" value={confirmation} onValueChange={setConfirmation} placeholder={name} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <div className="project-delete-actions">
            <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={close}>Отмена</GlassButton>
            <GlassButton material="tinted" size="sm" type="submit" className="project-delete-button confirm" disabled={!canDelete}>Удалить проект</GlassButton>
          </div>
        </form>
      </GlassDialog>
    </>
  )
}
