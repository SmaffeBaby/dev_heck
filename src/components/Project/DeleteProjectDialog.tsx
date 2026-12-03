import { Trash2 } from 'lucide-react'
import { useDeleteProjectDialog } from '../../composables/Project/useDeleteProjectDialog'

export function DeleteProjectDialog({ name }: { name: string }) {
  const { dialog, confirmation, setConfirmation, open, close, canDelete } = useDeleteProjectDialog(name)

  return (
    <>
      <button type="button" className="project-delete-button" onClick={open}>
        <Trash2 size={16} /> Удалить проект
      </button>
      <dialog ref={dialog} className="project-delete-dialog" aria-labelledby="delete-project-title" aria-describedby="delete-project-description">
        <form method="post" action={`/project-delete/${name}`}>
          <h2 id="delete-project-title">Удаление проекта</h2>
          <p id="delete-project-description">Каталог проекта <strong>{name}</strong> будет перемещён в <code>~/dev-projects/.trash</code>. Чтобы подтвердить удаление, введите название проекта целиком.</p>
          <label htmlFor="delete-project-confirmation">Название проекта</label>
          <input id="delete-project-confirmation" name="confirmation" value={confirmation} onChange={event => setConfirmation(event.target.value)} placeholder={name} autoComplete="off" autoCapitalize="none" spellCheck={false} required />
          <div className="project-delete-actions">
            <button type="button" className="refresh-button" onClick={close}>Отмена</button>
            <button type="submit" className="project-delete-button confirm" disabled={!canDelete}>Удалить проект</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
