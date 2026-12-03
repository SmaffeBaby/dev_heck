import { Copy, ExternalLink, ShieldCheck } from 'lucide-react'
import { useProjectPublication } from '../../composables/Project/useProjectPublication'

export function ProjectPublication({ name }: { name: string }) {
  const { guide, copyStatus, copyPrompt } = useProjectPublication(name)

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
        <p>Чтобы открывать стартовую страницу по адресу <code>{guide.url}</code>, используйте существующий HTTPS-прокси CRM. Порт 443 на Windows уже направлен на него. Изменения применяются вручную.</p>
        <ol>
          <li>
            <h3>Запустите статическую страницу на Dev</h3>
            <p>В PowerShell откройте SSH и выполните команды в Linux. Docker выберет свободный порт. Если контейнер уже создан, используйте его порт из последней команды.</p>
            <pre><code>ssh -p 2223 devadmin@192.168.10.250</code></pre>
            <pre><code>{guide.start}</code></pre>
          </li>
          <li>
            <h3>Подготовьте маршрут в CRM</h3>
            <p>Подставьте полученный номер вместо <code>PORT</code> в проверку и блок Caddy. Продолжайте после того, как проверка вернёт стартовую страницу. Вставьте блок в существующий сайт <code>https://192.168.10.250</code> перед общим обработчиком запросов.</p>
            <pre><code>ssh -p 2222 magnat@192.168.10.250</code></pre>
            <pre><code>{guide.candidate}</code></pre>
            <pre><code>{guide.caddy}</code></pre>
          </li>
          <li>
            <h3>Проверьте конфигурацию и откройте страницу</h3>
            <p>В той же SSH-сессии примените конфигурацию после проверки. Копия исходного Caddyfile сохранится рядом с ним.</p>
            <pre><code>{guide.reload}</code></pre>
            <p><a href={guide.url} target="_blank" rel="noreferrer">{guide.url}</a></p>
          </li>
        </ol>
        <button className="refresh-button" type="button" onClick={copyPrompt}><Copy size={16} /> Скопировать промпт для ChatGPT</button>
        {copyStatus === 'copied' && <p role="status">Промпт скопирован.</p>}
        {copyStatus === 'manual' && <textarea aria-label="Промпт для ChatGPT" readOnly value={guide.prompt} rows={7} />}
      </section>
    </div>
  )
}
