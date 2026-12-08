import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, type FormEvent } from 'react'
import { publicationIsActive, type PublicationStatus } from '../../types/shared/publication'
import { publicProjectUrl } from '../../utils/Project/publication'

async function requestPublication(endpoint: string, init?: RequestInit): Promise<PublicationStatus | null> {
  const response = await fetch(endpoint, { cache: 'no-store', ...init })
  const result = await response.json() as { publication?: PublicationStatus | null; error?: string }
  if (!response.ok || result.publication === undefined) {
    throw new Error(result.error ?? 'Не удалось получить состояние публикации.')
  }
  return result.publication
}

export function useProjectPublication(name: string, onPublished: (url: string) => void) {
  const endpoint = `/project-publish/${name}`
  const queryClient = useQueryClient()
  const queryKey = ['project-publication', name] as const
  const reported = useRef<number | null>(null)
  const status = useQuery({
    queryKey,
    queryFn: ({ signal }) => requestPublication(endpoint, { signal }),
    refetchInterval: query => publicationIsActive(query.state.data) ? 2000 : false,
    retry: false,
  })
  const start = useMutation({
    mutationFn: () => requestPublication(endpoint, { method: 'POST' }),
    onMutate: () => queryClient.cancelQueries({ queryKey, exact: true }),
    onSuccess: publication => queryClient.setQueryData(queryKey, publication),
    onError: () => { void status.refetch() },
  })

  const publication = status.data
  useEffect(() => {
    if (publication?.phase === 'published' && reported.current !== publication.startedAt) {
      reported.current = publication.startedAt
      onPublished(publicProjectUrl(name))
    }
  }, [name, onPublished, publication])

  const pending = start.isPending || publicationIsActive(publication)
  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!pending) start.mutate()
  }

  return {
    publication, publish, pending,
    error: start.error?.message ?? status.error?.message ?? publication?.error,
  }
}
