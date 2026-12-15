import { defineWebSocketHandler } from 'nitro'
import WebSocket from 'ws'
import { backendUrl, backendHeaders } from '../backend/client.server'
import { authenticateWebSocket } from '../supabase/client.server'

const maxInput = 64 * 1024
const maxBuffer = 1024 * 1024
const sessions = new WeakMap<object, WebSocket>()

function disconnect(peer: object) {
  const session = sessions.get(peer)
  if (!session) return
  sessions.delete(peer)
  session.terminate()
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
    const url = backendUrl(`/internal/console/${environment}`)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new WebSocket(url, {
      headers: Object.fromEntries(backendHeaders()), handshakeTimeout: 5000,
      maxPayload: maxBuffer, perMessageDeflate: false,
    })
    sessions.set(peer, socket)

    function finish(code: number) {
      if (!sessions.has(peer)) return
      disconnect(peer)
      peer.close(code)
    }

    socket.on('message', (data, binary) => {
      const payload = Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data)
      peer.send(binary ? payload : payload.toString('utf8'))
      if (peer.bufferedAmount > maxBuffer) socket.pause()
    })
    socket.once('error', () => finish(1011))
    socket.once('close', code => finish(code === 1000 || code === 1009 ? code : 1011))
  },

  message(peer, message) {
    const socket = sessions.get(peer)
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const data = typeof message.rawData === 'string' ? message.rawData : message.uint8Array()
    const size = Buffer.byteLength(data)
    if (size > maxInput || socket.bufferedAmount + size > maxBuffer) {
      disconnect(peer)
      return peer.close(1009)
    }
    socket.send(data)
  },

  drain(peer) {
    sessions.get(peer)?.resume()
  },
  close: disconnect,
  error: disconnect,
})
