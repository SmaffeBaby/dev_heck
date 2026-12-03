export function getSupabaseSessionCookie() {
  return 'sb-dev-check-auth-token'
}

export function getSupabaseConfig(url?: string, publishableKey?: string) {
  if (!url || !publishableKey) {
    throw new Error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY before using Supabase.')
  }

  return { url, publishableKey }
}
