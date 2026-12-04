import { useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { ContainerAction, ContainerProgressEvent, ContainerScope, ContainerTarget, ProjectContainer } from '../../types/shared/containerActions'
import type { Environment } from '../../types/shared/inventory'

export function canChangeContainer(action: ContainerAction, { state, rebuildable }: ProjectContainer) {
  if (action === 'rebuild') return rebuildable && ['created', 'exited', 'running'].includes(state)
  return action === 'start'
    ? state === 'created' || state === 'exited'
    : state === 'running' || state === 'restarting' || state === 'paused'
}

type ProgressRow = ContainerTarget & {
  stage: 'queued' | 'working' | 'verifying' | 'done' | 'skipped' | 'failed'
  error?: string
}

type Batch = {
  action: ContainerAction
  phase: 'connecting' | 'discovering' | 'processing' | 'checkingPublication' | 'complete' | 'error'
  rows: ProgressRow[]
  summary?: Extract<ContainerProgressEvent, { type: 'complete' }>
  error?: string
}

function updateBatch(batch: Batch, event: ContainerProgressEvent): Batch {
  switch (event.type) {
    case 'discovering':
      return { ...batch, phase: 'discovering' }
    case 'checkingPublication':
      return { ...batch, phase: 'checkingPublication' }
    case 'plan':
      return { ...batch, phase: 'processing', rows: event.containers.map(item => ({ ...item, stage: 'queued' })) }
    case 'working':
    case 'verifying':
    case 'result': {
      const progress: ProgressRow = {
        id: event.id,
        name: event.name,
        stage: event.type === 'result' ? event.outcome : event.type,
        error: event.type === 'result' ? event.error : undefined,
      }
      return { ...batch, rows: batch.rows.map(row => row.id === event.id ? progress : row) }
    }
    case 'complete':
      return { ...batch, phase: 'complete', summary: event }
    case 'error':
      return { ...batch, phase: 'error', error: event.error }
  }
}

async function consumeProgress(body: ReadableStream<Uint8Array>, receive: (event: ContainerProgressEvent) => void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  const receiveLine = (line: string) => {
    if (line.startsWith('data: ')) receive(JSON.parse(line.slice(6)))
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (pending + decoder.decode(value, { stream: true })).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) receiveLine(line)
    }
    receiveLine(pending + decoder.decode())
  } finally {
    reader.releaseLock()
  }
}

async function readContainerList(endpoint: string, signal?: AbortSignal): Promise<ProjectContainer[]> {
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error(await response.text())
  return response.json()
}

export function useContainerActions(environment: Environment, projectName: string) {
  const router = useRouter()
  const endpoint = `/project-containers/${environment}/${encodeURIComponent(projectName)}`
  const [containers, setContainers] = useState<ProjectContainer[] | null>(null)
  const [listError, setListError] = useState<string>()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batch, setBatch] = useState<Batch>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void readContainerList(endpoint, controller.signal).then(setContainers, () => {
      if (!controller.signal.aborted) setListError('Не удалось получить список контейнеров.')
    })
    return () => controller.abort()
  }, [endpoint])

  async function refresh() {
    try {
      const latest = await readContainerList(endpoint)
      setContainers(latest)
      setSelected(previous => new Set(latest.filter(item => previous.has(item.id)).map(item => item.id)))
      setListError(undefined)
    } catch {
      setListError('Не удалось обновить список контейнеров.')
    }
  }

  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function execute(action: ContainerAction, scope: ContainerScope) {
    if (running.current || !containers) return
    const ids = scope === 'all' ? [] : containers
      .filter(item => selected.has(item.id) && (action === 'rebuild' || canChangeContainer(action, item)))
      .map(item => item.id)
    if (scope === 'selected' && !ids.length) return

    running.current = true
    setBusy(true)
    setBatch({ action, phase: 'connecting', rows: [] })
    let finished = false
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, scope, ids }),
      })
      if (!response.ok) throw new Error(await response.text())
      if (!response.body) throw new Error('Сервер не передал данные о прогрессе.')
      await consumeProgress(response.body, event => {
        setBatch(previous => previous && updateBatch(previous, event))
        if (event.type === 'result') {
          const { id, state } = event
          if (state !== null) {
            setContainers(previous => previous?.map(item => item.id === id ? { ...item, state } : item) ?? null)
          }
        }
        if (event.type === 'complete' || event.type === 'error') finished = true
      })
      if (!finished) throw new Error('Связь прервалась до завершения операции.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось выполнить операцию.'
      setBatch(previous => previous && { ...previous, phase: 'error', error: message })
    } finally {
      await refresh()
      running.current = false
      setBusy(false)
      void router.invalidate()
    }
  }

  return {
    containers, listError, busy, selected, batch, toggle, execute, refresh,
    toggleAll: () => setSelected(selected.size === containers?.length ? new Set() : new Set(containers?.map(item => item.id))),
  }
}
