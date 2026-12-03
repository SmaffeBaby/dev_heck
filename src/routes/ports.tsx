import { createFileRoute } from '@tanstack/react-router'
import { PortsPage } from '../pages/PortsPage'
import { getDashboard } from '../services/inventory/dashboard'

export const Route = createFileRoute('/ports')({
  loader: () => getDashboard(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Используемые порты · dev_check' }] }),
  component: PortsPage,
})
