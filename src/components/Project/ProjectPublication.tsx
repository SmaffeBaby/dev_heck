import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useProjectPublication } from '../../composables/Project/useProjectPublication'
import { publicProjectLabel, publicProjectUrl } from '../../utils/Project/publication'

export function ProjectPublication({ name, published, onPublished }: {
  name: string
  published: boolean
  onPublished: (url: string) => void
}) {
  const { publication, publish } = useProjectPublication(onPublished)
  const pending = publication.status === 'pending'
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
        <ol>
          <li>
            <h3>Добавьте запись DNS в Timeweb</h3>
            <p>Тип <code>A</code>, имя <code>{publicProjectLabel(name)}.app</code>, значение <code>5.17.30.163</code>, TTL <code>600</code>.</p>
          </li>
          <li>
            <h3>Опубликуйте страницу</h3>
            <p>Контейнер Nginx будет отдавать опубликованную версию <code>index.html</code>. Caddy выпустит и будет продлевать сертификат Let’s Encrypt.</p>
            <form className="publication-form" method="post" action={`/project-publish/${name}`} onSubmit={publish}>
              <button type="submit" className="project-primary" disabled={pending}>
                {pending ? 'Публикация…' : published ? 'Обновить публикацию' : 'Опубликовать'}
              </button>
            </form>
            <div role="status">
              {pending && <p>Проверяем DNS и готовим HTTPS.</p>}
              {publication.status === 'awaitingCertificate' && (
                <p>Маршрут настроен. Caddy ещё выпускает сертификат. Повторите проверку кнопкой «Опубликовать» через минуту.</p>
              )}
            </div>
            {publication.status === 'error' && <p className="dash-alert" role="alert">{publication.error}</p>}
          </li>
        </ol>
      </section>
    </div>
  )
}
