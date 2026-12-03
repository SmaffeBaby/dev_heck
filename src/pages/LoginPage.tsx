import { getRouteApi } from '@tanstack/react-router'
import { LoginForm } from '../components/Login/LoginForm'

const loginRoute = getRouteApi('/login')

export function LoginPage() {
  const { error } = loginRoute.useSearch()

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 px-5 py-10 text-slate-950">
      <section className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-7 shadow-sm sm:p-9" aria-labelledby="login-title">
        <p className="mb-2 text-sm font-medium text-teal-800">dev_check</p>
        <h1 id="login-title" className="mb-7 text-2xl font-semibold tracking-tight">Вход в проект</h1>
        <LoginForm error={error} />
      </section>
    </main>
  )
}
