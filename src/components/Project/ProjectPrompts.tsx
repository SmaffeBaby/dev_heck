import { useSuspenseQuery } from '@tanstack/react-query'
import { ClipboardCopy, FileText } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Environment, Project } from '../../types/shared/inventory'
import { deploymentAccessQuery } from '../../queries/project'
import { buildDeploymentPrompt, parseDeploymentSsh, type DeploymentTarget } from '../../utils/Project/deploymentPrompt'

export function ProjectPrompts({ project, environment }: { project: Project; environment: Environment }) {
  const { data: access } = useSuspenseQuery(deploymentAccessQuery)
  const [target, setTarget] = useState<DeploymentTarget>({ host: '', port: '22', user: '', directory: '', url: '', localSource: '' })
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'selected'>('idle')
  const text = useRef<HTMLTextAreaElement>(null)
  const prompt = buildDeploymentPrompt(project, environment, access, target)
  const hasSshInput = Boolean(target.host || target.user || target.port !== '22')
  const invalidSsh = hasSshInput && !parseDeploymentSsh(target.host, target.port, target.user)

  function change(field: keyof DeploymentTarget, value: string) {
    setTarget(previous => ({ ...previous, [field]: value }))
    setCopyStatus('idle')
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopyStatus('copied')
    } catch {
      text.current?.focus()
      text.current?.select()
      setCopyStatus('selected')
    }
  }

  return (
    <section className="project-info-card deployment-prompt">
      <h2><FileText size={18} /> Промт развертывания</h2>
      <p className="dash-muted">Укажи параметры продакшена и скопируй промт в ChatGPT. Чтобы заменить стартовую страницу локальным проектом, укажи путь к его папке или архиву.</p>
      <label className="deployment-prompt-text">
        <span>Локальный источник (необязательно)</span>
        <input value={target.localSource ?? ''} onChange={event => change('localSource', event.target.value)} placeholder="/path/to/project или /path/to/project.zip" maxLength={1024} spellCheck={false} autoComplete="off" />
      </label>
      <fieldset className="deployment-target">
        <legend>Продакшен</legend>
        <div className="deployment-target-fields">
          <label>SSH-хост<input value={target.host} onChange={event => change('host', event.target.value)} placeholder="prod.example.com" maxLength={253} spellCheck={false} autoComplete="off" /></label>
          <label>Пользователь SSH<input value={target.user} onChange={event => change('user', event.target.value)} placeholder="deploy" maxLength={64} spellCheck={false} autoComplete="off" /></label>
          <label>Порт SSH<input value={target.port} onChange={event => change('port', event.target.value)} inputMode="numeric" maxLength={5} /></label>
        </div>
        {invalidSsh && <p className="dash-muted">Для команды SSH заполни хост, пользователя и порт от 1 до 65535.</p>}
        <div className="deployment-target-fields deployment-target-optional">
          <label>Каталог развёртывания<input value={target.directory} onChange={event => change('directory', event.target.value)} placeholder="/srv/project" maxLength={300} spellCheck={false} /></label>
          <label>Адрес сайта<input value={target.url} onChange={event => change('url', event.target.value)} placeholder="https://example.com" maxLength={300} spellCheck={false} /></label>
        </div>
      </fieldset>
      <label className="deployment-prompt-text">
        <span>Текст для ChatGPT</span>
        <textarea ref={text} value={prompt} readOnly rows={15} spellCheck={false} />
      </label>
      <div className="deployment-prompt-actions">
        <button type="button" className="project-primary" onClick={() => void copyPrompt()}><ClipboardCopy size={16} /> Скопировать промт</button>
        <span role="status">{copyStatus === 'copied' ? 'Промт скопирован.' : copyStatus === 'selected' ? 'Текст выделен. Скопируй его сочетанием клавиш.' : ''}</span>
      </div>
    </section>
  )
}
