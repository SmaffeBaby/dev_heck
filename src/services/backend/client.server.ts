export function backendUrl(path: string) {
  const target = process.env.DEV_CHECK_BACKEND_URL ?? 'http://127.0.0.1:3010'
  return new URL(path, target)
}

export function backendHeaders(init?: HeadersInit) {
  const headers = new Headers(init)
  const token = process.env.DEV_CHECK_INTERNAL_TOKEN
  if (token) headers.set('X-Dev-Check-Token', token)
  return headers
}

export function backendRequest(path: string, init?: RequestInit) {
  return fetch(backendUrl(path), { ...init, headers: backendHeaders(init?.headers), redirect: 'error' })
}

export async function backendJson<T>(path: string, body?: unknown, timeout = 60_000): Promise<T> {
  const response = await backendRequest(path, {
    ...(body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    signal: AbortSignal.timeout(timeout),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Backend operation unavailable')
  }
  return response.json() as Promise<T>
}

export function githubRequest(url: URL | string, init?: RequestInit) {
  const target = new URL(url)
  return backendRequest(`/internal/github${target.pathname}${target.search}`, init)
}

export const supabaseAuthFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  const authPath = /\/auth\/v1\/(user|token|logout)$/.exec(url.pathname)
  if (!authPath) throw new Error('Unsupported Supabase server request')
  const body = request.body ? await request.arrayBuffer() : undefined
  return backendRequest(`/internal/supabase/auth/v1/${authPath[1]}${url.search}`, {
    method: request.method, headers: request.headers, body, signal: request.signal,
  })
}
