import { createFileRoute, redirect } from '@tanstack/react-router'
import { getCurrentUser } from '../lib/session'

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const user = await getCurrentUser()
    if (!user) throw redirect({ to: '/login' })
    return { user }
  },
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  component: Home,
})

function Home() {
  const { user } = Route.useRouteContext()

  return (
    <main className="mx-auto flex max-w-3xl flex-wrap items-start justify-between gap-6 px-6 py-16 text-slate-950">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold">dev_check</h1>
        {user.email && <p className="mt-2 wrap-anywhere text-slate-600">{user.email}</p>}
      </div>
      <form action="/logout" method="post">
        <button type="submit" className="rounded-lg border border-slate-400 px-4 py-2 font-medium hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700">
          Выйти
        </button>
      </form>
    </main>
  )
}
