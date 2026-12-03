import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { createFileRoute } from '@tanstack/react-router'
import { isSameOriginForm, sessionError, sessionRedirect } from '../lib/session-form.server'
import { createSupabaseServerClient } from '../lib/supabase/client.server'

export const Route = createFileRoute('/logout')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!isSameOriginForm(request)) return sessionError('Запрос отклонён.', 403)

        const { error } = await createSupabaseServerClient().auth.signOut({ scope: 'local' })
        if (error && !isAuthSessionMissingError(error)) {
          return sessionError('Не удалось выйти. Попробуйте ещё раз.', 503)
        }

        return sessionRedirect('/login')
      },
    },
  },
})
