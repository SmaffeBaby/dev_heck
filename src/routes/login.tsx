import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { getCurrentUser } from '../lib/session'
import { isSameOriginForm, sessionError, sessionRedirect } from '../lib/session-form.server'
import { createSupabaseServerClient } from '../lib/supabase/client.server'

const loginErrors = {
  invalid: 'Проверьте email и пароль.',
  unconfirmed: 'Подтвердите email перед входом.',
  limited: 'Слишком много попыток. Попробуйте немного позже.',
  unavailable: 'Сервис входа временно недоступен. Попробуйте ещё раз.',
}

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>) => {
    const error = search.error
    return typeof error === 'string' && Object.hasOwn(loginErrors, error)
      ? { error: error as keyof typeof loginErrors }
      : {}
  },
  beforeLoad: async () => {
    if (await getCurrentUser()) throw redirect({ to: '/' })
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Вход · dev_check' }] }),
  server: {
    handlers: {
      POST: async ({ request }) => {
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
        if (!error) return sessionRedirect('/')
        if (error.status === 429) return sessionRedirect('/login?error=limited')
        if (isAuthRetryableFetchError(error) || (error.status ?? 0) >= 500) {
          return sessionRedirect('/login?error=unavailable')
        }
        return sessionRedirect(error.code === 'email_not_confirmed'
          ? '/login?error=unconfirmed'
          : '/login?error=invalid')
      },
    },
  },
  component: LoginPage,
})

const inputClass = 'mt-2 w-full rounded-lg border border-slate-400 px-3 py-2.5 text-base text-slate-950 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal-700'

function LoginPage() {
  const { error } = Route.useSearch()

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 px-5 py-10 text-slate-950">
      <section className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9" aria-labelledby="login-title">
        <p className="mb-2 text-sm font-medium text-teal-800">dev_check</p>
        <h1 id="login-title" className="mb-7 text-2xl font-semibold tracking-tight">Вход в проект</h1>
        <form action="/login" method="post" className="space-y-5">
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
              {loginErrors[error]}
            </p>
          )}
          <label className="block text-sm font-medium">
            Email
            <input name="email" type="email" autoComplete="username" maxLength={254} required className={inputClass} />
          </label>
          <label className="block text-sm font-medium">
            Пароль
            <input name="password" type="password" autoComplete="current-password" required className={inputClass} />
          </label>
          <button type="submit" className="w-full rounded-lg bg-teal-800 px-4 py-2.5 font-semibold text-white outline-offset-2 hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-teal-700">
            Войти
          </button>
        </form>
      </section>
    </main>
  )
}
