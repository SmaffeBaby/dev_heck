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
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label="Питание проекта"
      aria-busy={busy}
      className="project-power-switch"
      disabled={busy || Boolean(listError) || !canSwitch}
      title={listError ?? (canSwitch ? actionLabel : label)}
      onClick={() => void execute(nextAction, 'all')}
    >
      <span className="project-power-track" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
