import { loginErrors, type LoginError } from '../../utils/Login/loginErrors'

export function LoginForm({ error }: { error?: LoginError }) {
  return (
    <form action="/login" method="post" className="login-form">
      {error && (
        <p role="alert" className="login-error">
          {loginErrors[error]}
        </p>
      )}
      <label>
        Email
        <input name="email" type="email" autoComplete="username" maxLength={254} required />
      </label>
      <label>
        Пароль
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <button type="submit">
        Войти
      </button>
    </form>
  )
}
