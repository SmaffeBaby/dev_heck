import type { HTMLAttributes, ReactElement } from 'react'

type GradientASCIIProps = HTMLAttributes<HTMLDivElement> & {
  colors?: string[]
  cellSize?: number
  density?: number
  glyphOpacity?: number
  gradientOpacity?: number
  glow?: number
  flow?: number
  speed?: number
  flicker?: number
  grain?: number
  dpr?: number
  lightMode?: boolean
  mouseInteraction?: boolean
  onUnavailable?: () => void
  clickEffect?: 'wave' | 'burst' | 'none'
}

export default function GradientASCII(props: GradientASCIIProps): ReactElement
