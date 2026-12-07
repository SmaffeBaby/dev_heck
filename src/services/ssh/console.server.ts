import { defineWebSocketHandler } from 'nitro'
import { Client, type ClientChannel } from 'ssh2'
import { authenticateWebSocket } from '../supabase/client.server'
import { getInventoryConnection } from './inventoryConnection.server'

const maxInput = 64 * 1024
const maxBuffer = 1024 * 1024

interface ConsoleSession {
  client: Client
  stream?: ClientChannel
  timer: ReturnType<typeof setTimeout>
  rows: number
  cols: number
}

const sessions = new WeakMap<object, ConsoleSession>()

function disconnect(peer: object) {
  const session = sessions.get(peer)
  if (!session) return
  sessions.delete(peer)
  clearTimeout(session.timer)
  session.client.destroy()
}

function terminalSize(message: string) {
  const match = /^(\d{1,3}),(\d{1,3})$/.exec(message)
  if (!match) return
  const rows = Number(match[1])
  const cols = Number(match[2])
  if (rows > 0 && rows <= 500 && cols > 0 && cols <= 500) return { rows, cols }
}

export default defineWebSocketHandler({
  async upgrade(request) {
    const url = new URL(request.url)
    // Nitro appends its internal WebSocket hop to the proxy's external protocol.
    const protocol = request.headers.get('X-Forwarded-Proto')?.split(',', 1)[0].trim().toLowerCase()
    const host = request.headers.get('X-Forwarded-Host')?.split(',', 1)[0].trim()
      || request.headers.get('Host') || url.host
    const secure = protocol ? protocol === 'https' || protocol === 'wss' : url.protocol === 'https:' || url.protocol === 'wss:'
    if (request.headers.get('Origin') !== `${secure ? 'https' : 'http'}://${host}`) {
      return new Response(null, { status: 403 })
    }
    const environment = url.pathname.split('/').at(-1)
    if (environment !== 'dev' && environment !== 'crm') return new Response(null, { status: 404 })

    const headers = new Headers({ 'Cache-Control': 'private, no-store' })
    try {
      if (!await authenticateWebSocket(request, secure, headers)) return new Response(null, { status: 401, headers })
    } catch {
      return new Response(null, { status: 503 })
    }
    return { headers, context: { environment }, perMessageDeflate: false }
  },

  open(peer) {
    const { environment } = peer.context
    if (environment !== 'dev' && environment !== 'crm') return peer.close(1008)

    const client = new Client()
    function finish(code: number) {
      if (!sessions.has(peer)) return
      disconnect(peer)
      peer.close(code)
    }
    const session: ConsoleSession = { client, rows: 24, cols: 80, timer: setTimeout(() => finish(1011), 15_000) }
    sessions.set(peer, session)
    client.on('error', () => finish(1011))
    client.once('close', () => finish(session.stream ? 1000 : 1011))
    client.once('ready', () => {
      client.shell({ term: 'xterm-256color', rows: session.rows, cols: session.cols }, (error, stream) => {
        if (!sessions.has(peer)) return
        if (error) return finish(1011)
        session.stream = stream
        clearTimeout(session.timer)
        stream.on('error', () => finish(1011))
        stream.once('close', () => finish(1000))
        stream.setWindow(session.rows, session.cols, 0, 0)
        peer.send('ready')

        function forward(data: Buffer) {
          peer.send(data)
          if (peer.bufferedAmount > maxBuffer) {
            stream.pause()
            stream.stderr.pause()
          }
        }
        stream.on('data', forward)
        stream.stderr.on('data', forward)
      })
    })
    try {
      client.connect({ ...getInventoryConnection(environment), keepaliveInterval: 30_000 })
    } catch {
      finish(1011)
    }
  },

  message(peer, message) {
    const session = sessions.get(peer)
    if (!session) return
    if (typeof message.rawData === 'string') {
      const size = terminalSize(message.rawData)
      if (size) {
        Object.assign(session, size)
        session.stream?.setWindow(size.rows, size.cols, 0, 0)
      }
      return
    }

    const data = message.uint8Array()
    if (!session.stream) return
    if (data.byteLength > maxInput || session.stream.writableLength + data.byteLength > maxBuffer) {
      disconnect(peer)
      return peer.close(1009)
    }
    session.stream.write(data)
  },

  drain(peer) {
    const stream = sessions.get(peer)?.stream
    stream?.resume()
    stream?.stderr.resume()
  },
  close: disconnect,
  error: disconnect,
})
