import { GlassInput } from '../liquid-glass/glass-input'
import { toast } from '../liquid-glass/glass-toast'
import { GlassButton } from '../liquid-glass/glass-button'
import { useSuspenseQuery } from '@tanstack/react-query'
import { ClipboardCopy, FileText } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Environment, Project } from '../../types/shared/inventory'
import { deploymentAccessQuery } from '../../queries/project'
import { buildDeploymentPrompt, parseDeploymentSsh, type DeploymentTarget } from '../../utils/Project/deploymentPrompt'

export function ProjectPrompts({ project, environment }: { project: Project; environment: Environment }) {
  const { data: access } = useSuspenseQuery(deploymentAccessQuery)
  const [target, setTarget] = useState<DeploymentTarget>({ host: '', port: '22', user: '', directory: '', url: '', localSource: '' })
  const [copyStatus, setCopyStatus] = useState<'idle' | 'selected'>('idle')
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
      setCopyStatus('idle')
      toast.success('Промт скопирован.')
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
        <GlassInput className="app-field w-full" clearable={false} value={target.localSource ?? ''} onValueChange={value => change('localSource', value)} placeholder="/path/to/project или /path/to/project.zip" maxLength={1024} spellCheck={false} autoComplete="off" />
      </label>
      <fieldset className="deployment-target">
        <legend>Продакшен</legend>
        <div className="deployment-target-fields">
          <label>SSH-хост<GlassInput className="app-field w-full" clearable={false} value={target.host} onValueChange={value => change('host', value)} placeholder="prod.example.com" maxLength={253} spellCheck={false} autoComplete="off" /></label>
          <label>Пользователь SSH<GlassInput className="app-field w-full" clearable={false} value={target.user} onValueChange={value => change('user', value)} placeholder="deploy" maxLength={64} spellCheck={false} autoComplete="off" /></label>
          <label>Порт SSH<GlassInput className="app-field w-full" clearable={false} value={target.port} onValueChange={value => change('port', value)} inputMode="numeric" maxLength={5} /></label>
        </div>
        {invalidSsh && <p className="dash-muted">Для команды SSH заполни хост, пользователя и порт от 1 до 65535.</p>}
        <div className="deployment-target-fields deployment-target-optional">
          <label>Каталог развёртывания<GlassInput className="app-field w-full" clearable={false} value={target.directory} onValueChange={value => change('directory', value)} placeholder="/srv/project" maxLength={300} spellCheck={false} /></label>
          <label>Адрес сайта<GlassInput className="app-field w-full" clearable={false} value={target.url} onValueChange={value => change('url', value)} placeholder="https://example.com" maxLength={300} spellCheck={false} /></label>
        </div>
      </fieldset>
      <label className="deployment-prompt-text">
        <span>Текст для ChatGPT</span>
        <textarea ref={text} value={prompt} readOnly rows={15} spellCheck={false} />
      </label>
      <div className="deployment-prompt-actions">
        <GlassButton material="tinted" size="sm" type="button" className="project-primary" onClick={() => void copyPrompt()}><ClipboardCopy size={16} /> Скопировать промт</GlassButton>
        <span role="status">{copyStatus === 'selected' ? 'Текст выделен. Скопируй его сочетанием клавиш.' : ''}</span>
      </div>
    </section>
  )
}
