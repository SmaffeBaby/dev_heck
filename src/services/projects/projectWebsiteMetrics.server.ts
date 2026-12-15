import type { WebsiteMetricsResult } from '../../types/shared/projectWebsiteMetrics'
import { backendJson } from '../backend/client.server'

export function measureWebsite(url: URL) {
  return backendJson<WebsiteMetricsResult>('/internal/websites/measure', { url: url.href }, 42_000)
    .catch((): WebsiteMetricsResult => ({ error: 'browser' }))
}
