import { GlassDialog } from '../shared/GlassDialog'
import { GlassButton } from '../liquid-glass/glass-button'
import { Copy, X } from 'lucide-react'
import { useState } from 'react'
import type { RefObject } from 'react'
import type { ContainerAction, ProjectContainer } from '../../types/shared/containerActions'

const commands = [
  { action: 'rebuild', label: 'Пересборка' },
  { action: 'stop', label: 'Остановка' },
  { action: 'start', label: 'Запуск' },
] as const satisfies readonly { action: ContainerAction; label: string }[]

export function ContainerCommandsDialog({ dialog, targets }: {
  dialog: RefObject<HTMLDialogElement | null>
  targets: ProjectContainer[]
}) {
  const [feedback, setFeedback] = useState('')

  async function copy(command: string, label: string) {
    try {
      await navigator.clipboard.writeText(command)
      setFeedback(`Скопировано. ${label}.`)
    } catch {
      setFeedback('Буфер обмена недоступен. Команду можно выделить и скопировать вручную.')
    }
  }

  return (
    <GlassDialog ref={dialog} className="container-commands-dialog" aria-labelledby="container-commands-title" onClose={() => setFeedback('')}>
      <div className="container-commands-heading">
        <h2 id="container-commands-title">Команды Docker</h2>
        <button type="button" className="container-icon-button" aria-label="Закрыть команды Docker" onClick={() => dialog.current?.close()}><X size={17} /></button>
      </div>
      <p className="dash-muted">Выполняйте команды на сервере проекта. Контейнеров выбрано: {targets.length}.</p>
      {commands.map(({ action, label }) => {
        const occurrences = new Map<string, number>()
        for (const target of targets) {
          const line = target.commands?.[action]
          if (line) occurrences.set(line, (occurrences.get(line) ?? 0) + 1)
        }
        let incomplete = false
        let unavailable = false
        const lines = new Set<string>()
        for (const target of targets) {
          const line = target.commands?.[action]
          if (!line) unavailable = true
          else if (action === 'rebuild' && (occurrences.get(line) ?? 0) < (target.composeReplicas ?? 1)) incomplete = true
          else lines.add(line)
        }
        const text = [...lines].join('\n')
        return (
          <section key={action} aria-label={label} className="container-command-block">
            <div>
              <h3>{label}</h3>
              {text && <GlassButton size="sm" pull={false} type="button" className="refresh-button" aria-label={`Скопировать: ${label}`} onClick={() => void copy(text, label)}><Copy size={14} /> Скопировать</GlassButton>}
            </div>
            {text && <pre><code>{text}</code></pre>}
            {incomplete && <p className="dash-muted">Для пересборки сервиса Compose выберите все его реплики.</p>}
            {unavailable && <p className="dash-muted">Для некоторых выбранных контейнеров команда недоступна.</p>}
          </section>
        )
      })}
      <p className="container-command-feedback" role="status">{feedback}</p>
    </GlassDialog>
  )
}
