import { createServerClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr'
import { getCookies, getRequestProtocol, setCookie, setResponseHeader } from '@tanstack/react-start/server'
import { supabaseAuthFetch } from '../backend/client.server'
import { getSupabaseConfig, getSupabaseSessionCookie } from './config'

export function getSupabaseServerConfig() {
  const { url, publishableKey } = getSupabaseConfig(
    process.env.VITE_SUPABASE_URL ?? import.meta.env.VITE_SUPABASE_URL,
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  )

  return { url: process.env.SUPABASE_INTERNAL_URL || url, publishableKey }
}

export function createSupabaseServerClient() {
  const { url, publishableKey } = getSupabaseServerConfig()

  return createServerClient(url, publishableKey, {
    global: { fetch: supabaseAuthFetch },
    cookieOptions: {
      name: getSupabaseSessionCookie(),
      httpOnly: true,
      secure: getRequestProtocol() === 'https',
      sameSite: 'lax',
    },
    cookies: {
      getAll: () => Object.entries(getCookies()).map(([name, value]) => ({ name, value })),
      setAll(cookies, headers) {
        for (const { name, value, options } of cookies) {
          setCookie(name, value, options)
        }
        for (const [name, value] of Object.entries(headers)) {
          setResponseHeader(name, value)
        }
      },
    },
  })
}

export async function authenticateWebSocket(request: Request, secure: boolean, headers: Headers) {
  const { url, publishableKey } = getSupabaseServerConfig()
  const client = createServerClient(url, publishableKey, {
    global: { fetch: supabaseAuthFetch },
    cookieOptions: { name: getSupabaseSessionCookie(), httpOnly: true, secure, sameSite: 'lax' },
    cookies: {
      getAll: () => parseCookieHeader(request.headers.get('Cookie') ?? '')
        .flatMap(({ name, value }) => value === undefined ? [] : [{ name, value }]),
      setAll(cookies) {
        for (const { name, value, options } of cookies) {
          headers.append('Set-Cookie', serializeCookieHeader(name, value, options))
        }
      },
    },
  })
  const { data: { user }, error } = await client.auth.getUser()
  return !error && Boolean(user)
}
