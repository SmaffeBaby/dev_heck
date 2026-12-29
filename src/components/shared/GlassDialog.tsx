import type { ComponentProps } from 'react'
import { GlassLayer } from '../liquid-glass/glass-layer'

export function GlassDialog({ children, ...props }: ComponentProps<'dialog'>) {
  return (
    <dialog {...props} data-glass-host="">
      <GlassLayer surface="frosted" swell={false} />
      {children}
    </dialog>
  )
}
