export const deleteProjectErrors = {
  confirmation: 'Введите точное название проекта.',
  active: 'У проекта есть запущенные контейнеры. Остановите их перед удалением каталога.',
  unavailable: 'Не удалось переместить каталог в корзину. Попробуйте ещё раз.',
} as const

export type DeleteProjectError = keyof typeof deleteProjectErrors

export function parseDeleteProjectError(value: unknown): DeleteProjectError | undefined {
  return typeof value === 'string' && Object.hasOwn(deleteProjectErrors, value) ? value as DeleteProjectError : undefined
}
