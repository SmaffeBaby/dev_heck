import { createFileRoute } from '@tanstack/react-router'
import { CertificatesPage } from '../pages/CertificatesPage'
import { dashboardQuery } from '../queries/dashboard'

export const Route = createFileRoute('/certificates')({
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery).then(() => undefined),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'TLS-сертификаты · dev_check' }] }),
  component: CertificatesPage,
})
