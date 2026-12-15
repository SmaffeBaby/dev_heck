import type { GitHubRepository } from '../../types/shared/projectGit'
import { backendJson } from '../backend/client.server'

type RepositoryRef = Pick<GitHubRepository, 'owner' | 'name'>

export function parseRepository(value: string): RepositoryRef | undefined {
  const match = /^([a-z\d][a-z\d-]{0,38})\/([a-z\d_.-]{1,100})$/i.exec(value.trim())
  if (match && match[2] !== '.' && match[2] !== '..') return { owner: match[1], name: match[2] }
}

export function readGitHubRepository(repo: RepositoryRef, useToken: boolean, accountToken?: string, branch?: string) {
  return backendJson<GitHubRepository>('/internal/repositories', { ...repo, useToken, accountToken, branch }, 80_000)
    .catch((): GitHubRepository => ({
      ...repo, state: 'unavailable', branches: null, commits: null, runs: null, contributors: null,
    }))
}
