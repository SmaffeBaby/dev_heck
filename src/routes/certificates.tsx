import { createFileRoute } from '@tanstack/react-router'
import { CertificatesPage } from '../pages/CertificatesPage'
import { getDashboard } from '../services/inventory/dashboard'

export const Route = createFileRoute('/certificates')({
  loader: () => getDashboard(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'TLS-сертификаты · dev_check' }] }),
  component: CertificatesPage,
})
