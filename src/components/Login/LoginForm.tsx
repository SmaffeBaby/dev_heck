import { GlassInput } from '../liquid-glass/glass-input'
import { GlassButton } from '../liquid-glass/glass-button'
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
        <GlassInput className="app-field w-full" clearable={false} name="email" type="email" autoComplete="username" maxLength={254} required />
      </label>
      <label>
        Пароль
        <GlassInput className="app-field w-full" clearable={false} name="password" type="password" autoComplete="current-password" required />
      </label>
      <GlassButton material="tinted" size="sm" type="submit">
        Войти
      </GlassButton>
    </form>
  )
}
