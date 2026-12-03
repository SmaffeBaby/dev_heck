export const stackSections = {
  frontend: 'Frontend',
  backend: 'Backend',
  database: 'Базы данных',
  native: 'Нативное приложение',
  infrastructure: 'Инфраструктура',
  tooling: 'Инструменты',
} as const

export type StackSection = keyof typeof stackSections

export function parseProjectSearch(search: Record<string, unknown>): { tab?: 'containers' | 'stack'; section?: StackSection } {
  if (search.tab === 'containers') return { tab: 'containers' }
  if (search.tab !== 'stack') return {}
  const section = search.section
  return typeof section === 'string' && Object.hasOwn(stackSections, section)
    ? { tab: 'stack', section: section as StackSection }
    : { tab: 'stack' }
}
