import { useQuery, useQueryClient } from '@tanstack/react-query'
import { dashboardQuery } from '../../queries/dashboard'
import { projectContainerDiskQuery, projectContainersQuery } from '../../queries/project'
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

export function useContainerActions(environment: Environment, projectName: string, enabled: boolean) {
  const queryClient = useQueryClient()
  const endpoint = `/project-containers/${environment}/${encodeURIComponent(projectName)}`
  const options = projectContainersQuery(endpoint)
  const { data: containers = null, isError, isFetching, refetch } = useQuery({ ...options, enabled })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batch, setBatch] = useState<Batch>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)

  useEffect(() => {
    if (containers) {
      setSelected(previous => new Set(containers.filter(item => previous.has(item.id)).map(item => item.id)))
    }
  }, [containers])

  function toggle(id: string) {
    setSelected(previous => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function execute(action: ContainerAction, scope: ContainerScope, targets: ReadonlySet<string> = selected) {
    if (running.current || !containers) return
    const ids = scope === 'all' ? [] : containers
      .filter(item => targets.has(item.id) && (action === 'rebuild' || canChangeContainer(action, item)))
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
        if (event.type === 'result' && event.state !== null) {
          const { id, state } = event
          queryClient.setQueryData(options.queryKey, previous =>
            previous?.map(item => item.id === id ? { ...item, state } : item))
        }
        if (event.type === 'complete' || event.type === 'error') finished = true
      })
      if (!finished) throw new Error('Связь прервалась до завершения операции.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось выполнить операцию.'
      setBatch(previous => previous && { ...previous, phase: 'error', error: message })
    } finally {
      await queryClient.invalidateQueries({ queryKey: options.queryKey, refetchType: 'all' })
      running.current = false
      setBusy(false)
      void queryClient.invalidateQueries({ queryKey: dashboardQuery.queryKey })
      void queryClient.invalidateQueries({ queryKey: projectContainerDiskQuery(environment, projectName).queryKey })
    }
  }

  return {
    containers, busy, selected, batch, toggle, execute,
    refreshing: isFetching,
    listError: isError ? (containers ? 'Не удалось обновить список контейнеров.' : 'Не удалось получить список контейнеров.') : undefined,
    refresh: refetch,
    toggleAll: (ids: readonly string[]) => setSelected(previous => {
      const next = new Set(previous)
      const allSelected = ids.every(id => previous.has(id))
      for (const id of ids) {
        if (allSelected) next.delete(id)
        else next.add(id)
      }
      return next
    }),
  }
}
