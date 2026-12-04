import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { isSameOriginForm, sessionError, sessionRedirect } from '../../utils/shared/sessionForm.server'
import { createSupabaseServerClient } from '../supabase/client.server'
import { clearGitHubCookies } from './githubAccount.server'

export async function handleLogout(request: Request) {
  if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)

  const { error } = await createSupabaseServerClient().auth.signOut({ scope: 'local' })
  if (error && !isAuthSessionMissingError(error)) {
    return sessionError('Не удалось выйти. Попробуйте ещё раз.', 503)
  }

  clearGitHubCookies()
  return sessionRedirect('/login')
}
