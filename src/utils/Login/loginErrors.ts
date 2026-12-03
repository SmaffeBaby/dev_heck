export const loginErrors = {
  invalid: 'Проверьте email и пароль.',
  unconfirmed: 'Подтвердите email перед входом.',
  limited: 'Слишком много попыток. Попробуйте немного позже.',
  unavailable: 'Сервис входа временно недоступен. Попробуйте ещё раз.',
}

export type LoginError = keyof typeof loginErrors

export function parseLoginSearch(search: Record<string, unknown>): { error?: LoginError } {
  const error = search.error
  return typeof error === 'string' && Object.hasOwn(loginErrors, error)
    ? { error: error as LoginError }
    : {}
}
