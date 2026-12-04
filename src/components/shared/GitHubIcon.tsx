import { siGithub } from 'simple-icons'

export function GitHubIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d={siGithub.path} />
    </svg>
  )
}
