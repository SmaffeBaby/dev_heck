import { isGitHubConnectionMessage, type GitHubConnectionMessage } from '../shared/githubConnection'
import { parseDeleteProjectError, type DeleteProjectError } from './deleteProject'

export const stackSections = {
  frontend: 'Frontend',
  backend: 'Backend',
  database: 'Базы данных',
  native: 'Нативное приложение',
  infrastructure: 'Инфраструктура',
  tooling: 'Инструменты',
} as const

export type StackSection = keyof typeof stackSections

export function parseProjectSearch(search: Record<string, unknown>): { tab?: 'git' | 'containers' | 'releases' | 'files' | 'stack' | 'prompts' | 'publish'; section?: StackSection; github?: GitHubConnectionMessage; deleteError?: DeleteProjectError } {
  const deleteError = parseDeleteProjectError(search.deleteError)
  if (deleteError) return { deleteError }
  if (search.tab === 'publish') return { tab: 'publish' }
  if (search.tab === 'git') {
    const { github } = search
    return isGitHubConnectionMessage(github)
      ? { tab: 'git', github } : { tab: 'git' }
  }
  if (search.tab === 'containers') return { tab: 'containers' }
  if (search.tab === 'releases') return { tab: 'releases' }
  if (search.tab === 'files') return { tab: 'files' }
  if (search.tab === 'prompts') return { tab: 'prompts' }
  if (search.tab !== 'stack') return {}
  const section = search.section
  return typeof section === 'string' && Object.hasOwn(stackSections, section)
    ? { tab: 'stack', section: section as StackSection }
    : { tab: 'stack' }
}
