import { useState, type FormEvent } from 'react'
import { getPublicationGuide } from '../../utils/Project/publication'

export function useProjectPublication(name: string, onPublished: (url: string) => void) {
  const guide = getPublicationGuide(name)
  const [publication, setPublication] = useState<
    { status: 'idle' | 'pending' }
    | { status: 'awaitingForwarding'; port: number }
    | { status: 'error'; error: string }
  >({ status: 'idle' })

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (publication.status === 'pending') return
    const form = event.currentTarget
    const data = new FormData(form)
    setPublication({ status: 'pending' })

    try {
      const response = await fetch(form.action, { method: 'POST', body: data })
      const result = await response.json()
      if (response.ok && result.published === true && typeof result.url === 'string') {
        onPublished(result.url)
        return
      }
      if (result.awaitingForwarding === true && Number.isInteger(result.port)) {
        setPublication({ status: 'awaitingForwarding', port: result.port })
        return
      }
      if (typeof result.error === 'string') {
        setPublication({ status: 'error', error: result.error })
        return
      }
    } catch {
      // The response can be lost after the server has already applied the route.
    }
    setPublication({ status: 'error', error: 'Не удалось подтвердить публикацию. Повторите попытку.' })
  }

  return { guide, publication, publish }
}
