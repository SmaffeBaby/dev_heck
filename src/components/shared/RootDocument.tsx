import { HeadContent, Scripts, useMatch } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import loginStyles from '../Login/login.css?inline'
import shellStyles from '../../shell.css?inline'
import appStyles from '../../styles.css?url'
import { SiteWallpaper } from './SiteWallpaper'

export function RootDocument({ children }: { children: ReactNode }) {
  const isLogin = Boolean(useMatch({ from: '/login', shouldThrow: false }))

  return (
    <html lang="ru">
      <head>
        <HeadContent />
        <style>{shellStyles}</style>
        {isLogin ? <style>{loginStyles}</style> : <link rel="stylesheet" href={appStyles} />}
      </head>
      <body>
        <SiteWallpaper />
        {children}
        <Scripts />
      </body>
    </html>
  )
}
