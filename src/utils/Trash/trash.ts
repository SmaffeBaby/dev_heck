import { isProjectName } from '../shared/projectName'

export const emptyTrashConfirmation = 'ОЧИСТИТЬ'
export const trashMessages = {
  restored: 'Проект восстановлен в Dev-projects.',
  conflict: 'Имя уже занято в Dev-projects. Проект остался в корзине.',
  deleted: 'Проект окончательно удалён из корзины.',
  emptied: 'Корзина очищена.',
  confirmation: 'Введите точный текст подтверждения.',
  changed: 'Содержимое корзины изменилось. Проверьте обновлённый список и повторите действие.',
  mounted: 'У одного из каталогов есть смонтированный том. Отключите его перед удалением.',
  unavailable: 'Не удалось выполнить операцию. Проверьте доступность Dev-ВМ и список корзины.',
} as const

export type TrashResult = keyof typeof trashMessages

export interface TrashEntry {
  id: string
  name: string
  archivedAt: number
}

export function parseTrashResult(search: Record<string, unknown>): { result?: TrashResult } {
  return typeof search.result === 'string' && Object.hasOwn(trashMessages, search.result)
    ? { result: search.result as TrashResult }
    : {}
}

export function trashProjectName(id: FormDataEntryValue | null) {
  if (typeof id !== 'string' || !/-[a-z0-9_]{8}$/.test(id)) return null
  const name = id.slice(0, -9)
  return isProjectName(name) ? name : null
}
