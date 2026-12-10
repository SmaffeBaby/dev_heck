import type { WebsiteMetricsResult } from '../../types/shared/projectWebsiteMetrics'

const active = new Map<string, Promise<WebsiteMetricsResult>>()

async function probeWebsite(url: URL): Promise<WebsiteMetricsResult> {
  const deadline = AbortSignal.timeout(38_000)
  const endpoint = process.env.WEBSITE_BROWSER_URL ?? 'http://website-browser:3011/measure'
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url.href }),
      redirect: 'error',
      signal: deadline,
    })
    const result = await response.json() as WebsiteMetricsResult
    if ('error' in result) return result
    if (!result.metrics?.resources) return { error: 'browser' }

    // Tabs opened before the browser metrics update still render the former HTTP fields.
    // Leave those timings empty instead of mixing the two measurements.
    const metrics = {
      ...result.metrics,
      totalMs: null,
      downloadMs: null,
      transferredBytes: null,
      dnsMs: null,
      tcpMs: null,
      tlsMs: null,
      httpVersion: result.metrics.protocol === 'h2' ? '2' : result.metrics.protocol === 'h3' ? '3' : '1.1',
    }
    return { metrics }
  } catch {
    return { error: deadline.aborted ? 'timeout' : 'browser' }
  }
}

export function measureWebsite(url: URL) {
  const existing = active.get(url.href)
  if (existing) return existing
  const promise = probeWebsite(url).finally(() => active.delete(url.href))
  active.set(url.href, promise)
  return promise
}
