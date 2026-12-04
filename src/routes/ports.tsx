import { createFileRoute } from '@tanstack/react-router'
import { PortsPage } from '../pages/PortsPage'
import { dashboardQuery } from '../queries/dashboard'

export const Route = createFileRoute('/ports')({
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Используемые порты · dev_check' }] }),
  component: PortsPage,
})
