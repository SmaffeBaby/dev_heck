import { createFileRoute } from '@tanstack/react-router'
import { TrashPage } from '../pages/TrashPage'
import { getTrash } from '../services/projects/trash'
import { handleTrash } from '../services/projects/trash.server'
import { parseTrashResult } from '../utils/Trash/trash'

export const Route = createFileRoute('/trash')({
  validateSearch: parseTrashResult,
  loader: () => getTrash(),
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: 'Корзина · dev_check' }] }),
  server: { handlers: { POST: ({ request }) => handleTrash(request) } },
  component: TrashPage,
})
