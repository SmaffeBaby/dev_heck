import { backendJson } from '../backend/client.server'
import type { Environment } from '../../types/shared/inventory'

type Script = 'dev-projects.py' | 'dev-trash.py' | 'publish-project.py' | 'container-actions.py' | 'project-files.py' | 'project-git.py'

type Output = { code: number; output: string }

export function runRemotePython(
  environment: Environment,
  file: Script,
  args: string[],
  options: { timeout: number; passSudoPassword?: boolean },
) {
  return backendJson<Output>('/internal/ssh', { environment, file, args, ...options }, (options.timeout + 11) * 1000)
}
