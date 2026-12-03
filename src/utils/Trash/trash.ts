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
  portChanged: 'Порт или содержимое корзины изменились. Проверьте проект и повторите действие.',
  portUnavailable: 'Не удалось подтвердить снятие маршрута в Caddy. Проверьте CRM и повторите действие.',
} as const

export type TrashResult = keyof typeof trashMessages

export interface TrashEntry {
  id: string
  name: string
  archivedAt: number
  publicationPort?: number
}

export function getWindowsPortRemovalCommands(port: number) {
  return [
    `netsh interface portproxy delete v4tov4 listenaddress=192.168.10.250 listenport=${port}`,
    `Remove-NetFirewallRule -Name 'dev-check-https-${port}'`,
  ].join('\n')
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
