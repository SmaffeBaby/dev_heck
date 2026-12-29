import { Switch as GlassSwitch } from '../liquid-glass/controls/Switch'
import { canChangeContainer, type useContainerActions } from '../../composables/Project/useContainerActions'

const pendingLabels = {
  start: 'Включаем…',
  stop: 'Выключаем…',
  rebuild: 'Пересобираем…',
}

export function ProjectPowerSwitch({ actions }: { actions: ReturnType<typeof useContainerActions> }) {
  const { containers, busy, batch, listError, execute } = actions
  const active = containers?.some(container => canChangeContainer('stop', container)) ?? false
  const nextAction = active ? 'stop' : 'start'
  const canSwitch = containers?.some(container => canChangeContainer(nextAction, container))
  let label = active ? 'Включён' : 'Выключен'
  if (busy && batch) label = pendingLabels[batch.action]
  else if (listError) label = 'Статус неизвестен'
  else if (!containers) label = 'Проверяем…'
  else if (containers.length === 0) label = 'Нет контейнеров'
  const actionLabel = active ? 'Остановить все контейнеры проекта' : 'Запустить все контейнеры проекта'

  return (
    <div className="project-power-switch" aria-busy={busy} title={listError ?? (canSwitch ? actionLabel : label)}>
      <GlassSwitch label={label} aria-label="Питание проекта" color="#25834d" size="sm"
        checked={active} disabled={busy || Boolean(listError) || !canSwitch}
        onChange={next => { if (next !== active) void execute(nextAction, 'all') }} />
    </div>
  )
}
