export type WebsiteResourceKind = 'document' | 'css' | 'javascript' | 'fonts' | 'images' | 'other'

export interface WebsiteMetrics {
  measuredAt: string
  status: number
  protocol: string
  redirects: number
  ttfbMs: number | null
  fcpMs: number | null
  lcpMs: number | null
  domContentLoadedMs: number | null
  loadMs: number | null
  scriptMs: number | null
  layoutMs: number | null
  resources: Record<WebsiteResourceKind, { requests: number; bytes: number }>
  failedRequests: number
  incomplete: boolean
}

export type WebsiteMetricsResult =
  | { metrics: WebsiteMetrics }
  | { error: 'no-site' | 'timeout' | 'tls' | 'connection' | 'browser' | 'busy' | 'redirect' }
