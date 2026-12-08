import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useProjectPublication } from '../../composables/Project/useProjectPublication'
import { publicProjectUrl } from '../../utils/Project/publication'
import { PublicationProgress } from './PublicationProgress'

export function ProjectPublication({ name, published, onPublished }: {
  name: string
  published: boolean
  onPublished: (url: string) => void
}) {
  const { publication, publish, pending, error } = useProjectPublication(name, onPublished)
  const url = publicProjectUrl(name)

  return (
    <div className="publication-panel">
      <section className="project-info-card publication-preview">
        <div>
          <h2><ShieldCheck size={18} /> HTTPS-превью</h2>
          <p>Панель открывает <code>index.html</code> из каталога проекта. Для просмотра нужен вход в dev_check.</p>
        </div>
        <a className="project-primary" href={`/project-preview/${name}`} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Открыть превью</a>
      </section>
      <section className="project-info-card publication-guide">
        <h2>Публикация в интернете</h2>
        <p>Стартовая страница будет доступна всем по адресу <code>{url}</code>.</p>
        <p>Панель настроит DNS в Timeweb и проверит доступность адреса раз в минуту. Когда запись появится в публичном DNS, панель опубликует страницу и проверит HTTPS.</p>
        <form className="publication-form" method="post" action={`/project-publish/${name}`} onSubmit={publish}>
          <button type="submit" className="project-primary" disabled={pending}>
            {pending ? 'Публикация…' : published ? 'Обновить публикацию' : 'Опубликовать'}
          </button>
        </form>
        {publication && <PublicationProgress publication={publication} />}
        {error && <p className="dash-alert" role="alert">{error}</p>}
      </section>
    </div>
  )
}
