import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { createSupabaseServerClient } from '../supabase/client.server'

export const getCurrentUser = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('Cache-Control', 'private, no-store')

  const { data: { user }, error } = await createSupabaseServerClient().auth.getUser()
  if (error && (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500)) {
    throw new Error('Supabase Auth недоступен. Попробуйте ещё раз.')
  }

  return user ? { id: user.id, email: user.email ?? null } : null
})
