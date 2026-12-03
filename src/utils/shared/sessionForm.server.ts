import { getRequestUrl } from '@tanstack/react-start/server'

const headers = { 'Cache-Control': 'private, no-store' }

export function isSameOriginForm(request: Request) {
  return request.headers.get('Origin') === getRequestUrl().origin
}

export function sessionError(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

export function sessionRedirect(location: string) {
  return new Response(null, { status: 303, headers: { ...headers, Location: location } })
}
