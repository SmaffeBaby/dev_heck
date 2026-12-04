export const createProjectErrors = {
  invalid: 'Используйте 2–48 символов: строчные латинские буквы, цифры, дефис или подчёркивание. Начните с буквы.',
  addressTaken: 'Домен для этого названия уже занят. Выберите другое название.',
  exists: 'Каталог с таким названием уже есть в Dev-projects.',
  unavailable: 'Не удалось создать проект и запустить Nginx. Повторите попытку.',
} as const

export type CreateProjectError = keyof typeof createProjectErrors

export function parseCreateProjectSearch(search: Record<string, unknown>): { error?: CreateProjectError; name?: string } {
  const { error, name } = search
  return {
    error: typeof error === 'string' && Object.hasOwn(createProjectErrors, error) ? error as CreateProjectError : undefined,
    name: typeof name === 'string' ? name.slice(0, 48) : undefined,
  }
}
