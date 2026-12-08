export function timewebWriteToken() {
  return process.env.TIMEWEB_CLOUD_WRITE_TOKEN?.trim() || process.env.TIMEWEB_CLOUD_TOKEN?.trim()
}

export function timewebRequest(token: string, path: string, options: {
  method?: 'GET' | 'POST' | 'DELETE'
  body?: object
  deadline?: AbortSignal
} = {}) {
  const timeout = AbortSignal.timeout(6000)
  return fetch(`https://api.timeweb.cloud${path}`, {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.deadline ? AbortSignal.any([timeout, options.deadline]) : timeout,
    redirect: 'error',
  })
}
