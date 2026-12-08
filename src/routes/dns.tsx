import { createFileRoute } from '@tanstack/react-router'
import { DnsPage } from '../pages/DnsPage'
import { dashboardQuery } from '../queries/dashboard'

export const Route = createFileRoute('/dns')({
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'DNS-записи · dev_check' }] }),
  component: DnsPage,
})
