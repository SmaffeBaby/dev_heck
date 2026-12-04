import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import { createSupabaseServerClient } from '../supabase/client.server'
import { clearGitHubCookies } from './githubAccount.server'

export async function handleLogin(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)

  const form = await request.formData().catch(() => null)
  const email = form?.get('email')
  const password = form?.get('password')
  if (typeof email !== 'string' || !email.trim() || email.length > 254
    || typeof password !== 'string' || !password) {
    return sessionRedirect('/login?error=invalid')
  }

  const { error } = await createSupabaseServerClient().auth.signInWithPassword({
    email: email.trim(),
    password,
  })
  if (!error) {
    clearGitHubCookies()
    return sessionRedirect('/')
  }
  if (error.status === 429) return sessionRedirect('/login?error=limited')
  if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) {
    return sessionRedirect('/login?error=unavailable')
  }
  return sessionRedirect(error.code === 'email_not_confirmed'
    ? '/login?error=unconfirmed'
    : '/login?error=invalid')
}
