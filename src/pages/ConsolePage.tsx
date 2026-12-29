import { GlassButton } from '../components/liquid-glass/glass-button'
import { Link, getRouteApi } from '@tanstack/react-router'
import { ArrowLeft, Cable, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import '@xterm/xterm/css/xterm.css'
import type { Environment } from '../types/shared/inventory'

const route = getRouteApi('/console/$environment')
const messages = {
  connecting: 'Подключение…',
  connected: 'Подключено',
  closed: 'Сеанс завершён',
  error: 'Не удалось установить или сохранить SSH-соединение.',
}

export function ConsolePage() {
  const { environment } = route.useLoaderData()
  const name = environment === 'crm' ? 'CRM' : 'Dev-projects'

  return (
    <main className="dashboard-shell console-shell">
      <div className="dash-content console-content">
        <GlassButton asChild size="sm" pull={false}><Link to="/" className="refresh-button"><ArrowLeft size={16} aria-hidden="true" /> Обзор сервера</Link></GlassButton>
        <h1>Консоль {name}</h1>
        <ConsoleTerminal key={environment} environment={environment} name={name} />
      </div>
    </main>
  )
}

function ConsoleTerminal({ environment, name }: { environment: Environment; name: string }) {
  const mount = useRef<HTMLDivElement>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<keyof typeof messages>('connecting')

  useEffect(() => {
    const element = mount.current
    if (!element) return
    let disposed = false
    let cleanup = () => {}

    async function connect(element: HTMLDivElement) {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
      if (disposed) return

      const terminal = new Terminal({
        cursorBlink: true,
        fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
        fontSize: 14,
        scrollback: 5000,
        theme: { background: '#111c2c', foreground: '#e5edf8', cursor: '#a9c5ff', selectionBackground: '#355179' },
      })
      const fit = new FitAddon()
      terminal.loadAddon(fit)
      terminal.open(element)
      cleanup = () => terminal.dispose()
      fit.fit()

      const url = new URL(`/api/console/${environment}`, window.location.href)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url)
      socketRef.current = socket
      socket.binaryType = 'arraybuffer'
      let ready = false
      const encoder = new TextEncoder()

      function resize() {
        if (socket.readyState === WebSocket.OPEN) socket.send(`${terminal.rows},${terminal.cols}`)
      }

      function send(data: Uint8Array<ArrayBuffer>) {
        if (!ready || socket.readyState !== WebSocket.OPEN) return
        for (let offset = 0; offset < data.length; offset += 16_384) {
          socket.send(data.subarray(offset, offset + 16_384))
        }
      }

      socket.onopen = resize
      socket.onmessage = ({ data }) => {
        if (data === 'ready') {
          ready = true
          setStatus('connected')
          terminal.focus()
        } else if (data instanceof ArrayBuffer) {
          terminal.write(new Uint8Array(data))
        }
      }
      socket.onclose = ({ code }) => {
        socketRef.current = null
        setStatus(code === 1000 ? 'closed' : 'error')
      }
      terminal.onData(data => send(encoder.encode(data)))
      terminal.onBinary(data => send(Uint8Array.from(data, char => char.charCodeAt(0))))
      terminal.onResize(resize)
      const observer = new ResizeObserver(() => fit.fit())

      cleanup = () => {
        observer.disconnect()
        socket.onopen = socket.onmessage = socket.onclose = null
        socket.close()
        socketRef.current = null
        terminal.dispose()
      }
      observer.observe(element)
    }

    void connect(element).catch(() => {
      if (!disposed) {
        cleanup()
        setStatus('error')
      }
    })
    return () => {
      disposed = true
      cleanup()
    }
  }, [environment, attempt])

  const ended = status === 'closed' || status === 'error'
  return (
    <section className="console-panel" aria-label={`SSH-терминал ${name}`}>
      <div className="console-toolbar">
        <span className={status === 'connected' ? 'connection is-online' : 'connection'} role="status">
          <span />{messages[status]}
        </span>
        {ended ? (
          <GlassButton size="sm" pull={false} type="button" className="refresh-button" onClick={() => {
            setStatus('connecting')
            setAttempt(value => value + 1)
          }}><RefreshCw size={16} aria-hidden="true" /> Подключиться снова</GlassButton>
        ) : (
          <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={status !== 'connected'} onClick={() => socketRef.current?.close(1000)}>
            <Cable size={16} aria-hidden="true" /> Отключиться
          </GlassButton>
        )}
      </div>
      <div ref={mount} className="console-terminal" />
    </section>
  )
}
