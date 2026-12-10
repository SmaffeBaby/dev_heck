import { siDocker } from 'simple-icons'

export function DockerIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d={siDocker.path} />
    </svg>
  )
}
