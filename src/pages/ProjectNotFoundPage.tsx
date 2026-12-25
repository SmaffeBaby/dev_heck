import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'

export function ProjectNotFoundPage() {
  return (
    <main className="mx-auto max-w-xl px-5 py-16">
      <h1 className="mb-5 text-2xl font-semibold">Проект не найден</h1>
      <Link to="/" search={{ tab: 'projects' }} className="project-back"><ArrowLeft size={16} /> Все проекты</Link>
    </main>
  )
}
