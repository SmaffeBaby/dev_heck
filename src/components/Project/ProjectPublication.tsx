import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { useProjectPublication } from '../../composables/Project/useProjectPublication'
import { getWindowsForwardingCommands } from '../../utils/Project/publication'

export function ProjectPublication({ name, onPublished }: { name: string; onPublished: (url: string) => void }) {
  const { guide, publication, publish } = useProjectPublication(name, onPublished)
  const [port, setPort] = useState('')
  const pending = publication.status === 'pending'

  return (
    <div className="publication-panel">
      <section className="project-info-card publication-preview">
        <div>
          <h2><ShieldCheck size={18} /> HTTPS-превью</h2>
          <p>Панель открывает <code>index.html</code> из каталога проекта со своим действующим сертификатом. Для просмотра нужен вход в dev_check.</p>
        </div>
        <a className="project-primary" href={`/project-preview/${name}`} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Открыть превью</a>
      </section>
      <section className="project-info-card publication-guide">
        <h2>Публикация через существующий Caddy</h2>
        <p>Стартовая страница откроется по адресу <code>https://192.168.10.250:&lt;порт&gt;/</code>.</p>
        <ol>
          <li>
            <h3>Запустите статическую страницу на Dev</h3>
            <p>В PowerShell откройте SSH и выполните команды в Linux. Docker выберет свободный порт. Если контейнер уже создан, используйте его порт из последней команды.</p>
            <pre><code>ssh -p 2223 devadmin@192.168.10.250</code></pre>
            <pre><code>{guide.start}</code></pre>
          </li>
          <li>
            <h3>Опубликуйте страницу</h3>
            <form className="publication-form" method="post" action={`/project-publish/${name}`} onSubmit={publish}>
              <label>
                Порт из шага 1
                <input name="port" inputMode="numeric" pattern="[0-9]{1,5}" maxLength={5} placeholder="32768" required disabled={pending}
                  value={port} onChange={(event) => setPort(event.currentTarget.value)} />
              </label>
              <button type="submit" className="project-primary" disabled={pending}>
                {pending ? 'Публикация…' : 'Опубликовать'}
              </button>
            </form>
            <div role="status">
              {pending && <p>Проверяем контейнер и настраиваем маршрут в Caddy.</p>}
              {publication.status === 'awaitingForwarding' && (
                <p>Маршрут Caddy готов. Если порт <code>{publication.port}</code> ещё не проброшен, выполните команды из шага 3.</p>
              )}
            </div>
            {publication.status === 'error' && <p className="dash-alert" role="alert">{publication.error}</p>}
          </li>
          <li>
            <h3>Откройте порт на Windows Server при первой публикации</h3>
            <p>Для нового порта запустите PowerShell от имени администратора на сервере <code>192.168.10.250</code>. Команды пробросят порт в Caddy и разрешат подключения из офисной сети. После этого снова нажмите «Опубликовать».</p>
            <pre><code>{getWindowsForwardingCommands(port)}</code></pre>
          </li>
        </ol>
      </section>
    </div>
  )
}
