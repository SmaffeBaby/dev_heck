import { GlassToaster } from '../liquid-glass/glass-toast'
import { HeadContent, Scripts, useMatch } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import loginStyles from '../Login/login.css?inline'
import shellStyles from '../../shell.css?inline'
import appStyles from '../../styles.css?url'

export function RootDocument({ children }: { children: ReactNode }) {
  const isLogin = Boolean(useMatch({ from: '/login', shouldThrow: false }))

  return (
    <html lang="ru" data-glass-renderer="css">
      <head>
        <HeadContent />
        <style>{shellStyles}</style>
        {isLogin ? <style>{loginStyles}</style> : <link rel="stylesheet" href={appStyles} />}
      </head>
      <body>
        {children}
        {!isLogin && (
          <GlassToaster side="bottom" title="Уведомления" labels={{ less: 'Свернуть', clear: 'Очистить' }}
            aria-label="Уведомления" gather={false} className="app-toasts" />
        )}
        <Scripts />
      </body>
    </html>
  )
}
