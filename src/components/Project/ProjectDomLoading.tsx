import { ArrowRight, Braces, CodeXml, FileCode, Layers, Network, Workflow } from 'lucide-react'
import { useState } from 'react'
import type { DomEntry, DomResourceKind } from '../../types/shared/projectArchitecture'

const concurrentResources = {
  preload: { label: 'Предзагрузка', hint: 'Браузер может начать загрузку этих ресурсов до их использования.' },
  styles: { label: 'CSS и оформление', hint: 'Таблицы стилей загружаются во время разбора HTML. Стили могут влиять на момент отрисовки.' },
  asyncScripts: { label: 'Асинхронные скрипты', hint: 'Загружаются параллельно и выполняются по готовности. Порядок между ними не задан.' },
  media: { label: 'Изображения и фреймы', hint: 'Загружаются независимо от построения основного DOM.' },
  lazy: { label: 'Ленивая загрузка', hint: 'Браузер запрашивает эти ресурсы по мере необходимости, например при прокрутке.' },
} satisfies Partial<Record<DomResourceKind, { label: string; hint: string }>>

function ResourceList({ resource }: { resource: NonNullable<DomEntry['resources'][DomResourceKind]> }) {
  return (
    <ul className="dom-resource-list">
      {resource.items.map(item => <li key={item}><code>{item}</code></li>)}
      {resource.count > resource.items.length && <li>{resource.count} объявлений в файле</li>}
    </ul>
  )
}

export function ProjectDomLoading({ entries }: { entries: DomEntry[] }) {
  const [selected, setSelected] = useState(0)
  const entry = entries[selected] ?? entries[0]
  if (!entry) return null
  const { resources } = entry
  const framework = entry.kind === 'framework'
  const scripts = resources.deferredScripts
  const resourceGroups = Object.entries(concurrentResources).flatMap(([kind, description]) => {
    const resource = resources[kind as DomResourceKind]
    return resource ? [{ kind, resource, ...description }] : []
  })
  const steps = [
    { icon: Network, title: 'Запрос страницы', text: 'Браузер запрашивает HTML по адресу страницы.' },
    {
      icon: FileCode,
      title: 'HTML-документ',
      text: framework ? `${entry.framework ?? 'Фреймворк'} определяет HTML для маршрута.` : 'Браузер получает содержимое HTML-документа.',
      files: entry.shell && entry.shell !== entry.path ? [entry.path, entry.shell] : [entry.path],
    },
    {
      icon: Layers,
      title: 'Разбор HTML и DOM',
      text: resources.blockingScripts
        ? 'Парсер строит DOM. Обычные скрипты могут приостановить разбор в месте подключения.'
        : 'Парсер браузера создаёт узлы документа по мере чтения HTML.',
      resource: resources.blockingScripts,
    },
    ...(scripts ? [{
      icon: Braces,
      title: framework ? 'Клиентский JavaScript' : 'Отложенный JavaScript',
      text: framework
        ? 'Если маршрут использует клиентский код, фреймворк загружает его для запуска интерактивности.'
        : 'Скрипты с defer и обычные модули обрабатываются после разбора HTML.',
      resource: scripts,
    }] : []),
    { icon: Workflow, title: 'DOMContentLoaded', text: 'Браузер сообщает, что документ разобран и отложенные скрипты обработаны.' },
  ]

  return (
    <section className="project-info-card dash-section project-dom" aria-labelledby="project-dom-heading">
      <div className="dom-heading">
        <h2 id="project-dom-heading"><CodeXml size={18} aria-hidden="true" /> Загрузка DOM</h2>
        {entries.length > 1 && (
          <label>
            Точка входа
            <select value={selected < entries.length ? selected : 0} onChange={event => setSelected(Number(event.target.value))}>
              {entries.map((candidate, index) => (
                <option key={JSON.stringify([candidate.path, candidate.framework])} value={index}>
                  {candidate.framework ? `${candidate.framework} · ${candidate.path}` : candidate.path}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="dom-note">Порядок определён по файлам проекта. Фактические запросы зависят от страницы и браузера.</p>
      <ol className="dom-flow" data-js-step={Boolean(scripts)} aria-label="Последовательность загрузки документа">
        {steps.map(({ icon: Icon, title, text, files, resource }, index) => (
          <li key={title}>
            <span className="dom-step-icon"><Icon size={16} aria-hidden="true" /></span>
            <h3>{title}</h3>
            <p>{text}</p>
            {files && <ResourceList resource={{ items: files, count: files.length }} />}
            {resource && <ResourceList resource={resource} />}
            {index < steps.length - 1 && <ArrowRight className="dom-flow-arrow" size={16} aria-hidden="true" />}
          </li>
        ))}
      </ol>
      {resourceGroups.length > 0 && (
        <div className="dom-resources">
          <h3>Загрузка ресурсов</h3>
          <ul className="dom-resource-groups">
            {resourceGroups.map(({ kind, label, hint, resource }) => (
              <li key={kind}>
                <h4>{label}</h4>
                <p>{hint}</p>
                <ResourceList resource={resource} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
