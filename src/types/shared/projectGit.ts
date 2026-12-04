export interface GitHubRepository {
  owner: string
  name: string
  defaultBranch?: string
  activeBranch?: string
  state: 'ready' | 'restricted' | 'rate-limited' | 'unavailable'
  accessIssue?: 'reconnect' | 'installation-missing' | 'repository-missing' | 'installation-suspended' | 'organization-policy'
  branches: string[] | null
  commits: { sha: string; title: string; author: string; date: string }[] | null
  runs: { id: number; name: string; branch: string | null; status: string; date: string }[] | null
  contributors: { login: string; contributions: number }[] | null
}

export interface GitBranchSelection {
  repository: string
  branch: string
}
