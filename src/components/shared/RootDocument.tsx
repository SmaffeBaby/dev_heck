import { HeadContent, Scripts } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import GradientASCII from './GradientASCII/GradientASCII'

const wallpaperColors = ['#556cd8', '#f6f8ff', '#a5d8ff', '#38bdf8']

export function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <head>
        <HeadContent />
      </head>
      <body>
        <div className="site-wallpaper" aria-hidden="true">
          <GradientASCII
            colors={wallpaperColors}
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
          />
        </div>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
