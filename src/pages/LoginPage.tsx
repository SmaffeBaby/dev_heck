import { getRouteApi } from '@tanstack/react-router'
import { LoginForm } from '../components/Login/LoginForm'

const loginRoute = getRouteApi('/login')

export function LoginPage() {
  const { error } = loginRoute.useSearch()

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <p className="login-brand">dev_check</p>
        <h1 id="login-title">Вход в проект</h1>
        <LoginForm error={error} />
      </section>
    </main>
  )
}
