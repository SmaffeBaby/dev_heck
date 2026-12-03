import { createBrowserClient } from '@supabase/ssr'
import { getSupabaseConfig, getSupabaseSessionCookie } from './config'

export function getSupabaseBrowserClient() {
  const { url, publishableKey } = getSupabaseConfig(
    import.meta.env.VITE_SUPABASE_URL,
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  )

  const browserUrl = url.startsWith('/') ? new URL(url, window.location.origin).href : url
  return createBrowserClient(browserUrl, publishableKey, {
    cookieOptions: { name: getSupabaseSessionCookie() },
  })
}
