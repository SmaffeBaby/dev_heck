import { useEffect, useState } from 'react'
import type GradientASCII from './GradientASCII/GradientASCII'

const colors = ['#556cd8', '#f6f8ff', '#a5d8ff', '#38bdf8']

export function SiteWallpaper() {
  const [Animation, setAnimation] = useState<typeof GradientASCII>()
  const [showStatic, setShowStatic] = useState(false)

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches) return
    let disposed = false

    function load() {
      void import('./GradientASCII/GradientASCII').then(
        ({ default: Component }) => { if (!disposed) setAnimation(() => Component) },
        () => { if (!disposed) setShowStatic(true) },
      )
    }

    const idle = typeof window.requestIdleCallback === 'function'
    const id = idle ? window.requestIdleCallback(load, { timeout: 800 }) : window.setTimeout(load, 150)

    return () => {
      disposed = true
      if (idle) window.cancelIdleCallback(id)
      else window.clearTimeout(id)
    }
  }, [])

  return (
    <div className={showStatic ? 'site-wallpaper site-wallpaper-static' : 'site-wallpaper'} aria-hidden="true">
      {Animation && !showStatic && (
        <Animation
          colors={colors}
          cellSize={18}
          density={0.88}
          gradientOpacity={1}
          glow={0.1}
          flow={0.7}
          speed={0.45}
          flicker={0.32}
          grain={0.018}
          lightMode
          mouseInteraction={false}
          clickEffect="none"
          onUnavailable={() => setShowStatic(true)}
        />
      )}
    </div>
  )
}
