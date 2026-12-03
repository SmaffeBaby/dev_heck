import { loginErrors, type LoginError } from '../../utils/Login/loginErrors'

const inputClass = 'mt-2 w-full rounded-lg border border-slate-400 px-3 py-2.5 text-base text-slate-950 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal-700'

export function LoginForm({ error }: { error?: LoginError }) {
  return (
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
  )
}
