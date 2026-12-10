import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import { projectTarget, startBrowserProxy } from './website-browser-proxy.mjs'

const navigationTimeout = 12_000
const decodedResourceTypes = {
  Document: 'document', Stylesheet: 'css', Script: 'javascript', Font: 'fonts', Image: 'images',
}
const milliseconds = value => Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : null

async function measure(target) {
  const proxy = await startBrowserProxy(target)
  let browser
  try {
    try {
      browser = await chromium.launch({
        executablePath: process.env.WEBSITE_BROWSER_EXECUTABLE || undefined,
        chromiumSandbox: true,
        timeout: 8000,
        proxy: { server: proxy.url },
        args: ['--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--proxy-bypass-list=<-loopback>',
          ...(process.platform === 'linux' ? ['--disable-setuid-sandbox'] : [])],
      })
    } catch (error) {
      console.error('Chromium failed to start:', error.message)
      return { error: 'browser' }
    }

    let timer
    try {
      return await Promise.race([
        collectMetrics(browser, target),
        new Promise(resolve => { timer = setTimeout(() => resolve({ error: 'timeout' }), 28_000) }),
      ])
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    if (error.name === 'TimeoutError') return { error: 'timeout' }
    if (/ERR_CERT|ERR_SSL/.test(error.message)) return { error: 'tls' }
    return { error: 'connection' }
  } finally {
    await browser?.close().catch(() => undefined)
    proxy.close()
  }
}

async function collectMetrics(browser, target) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', acceptDownloads: false,
  })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const resources = { document: { requests: 0, bytes: 0 }, css: { requests: 0, bytes: 0 },
    javascript: { requests: 0, bytes: 0 }, fonts: { requests: 0, bytes: 0 },
    images: { requests: 0, bytes: 0 }, other: { requests: 0, bytes: 0 } }
  const requestTypes = new Map()
  let failedRequests = 0

  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Performance.enable')
  cdp.on('Network.responseReceived', event => requestTypes.set(event.requestId, decodedResourceTypes[event.type] ?? 'other'))
  cdp.on('Network.loadingFinished', event => {
    const kind = requestTypes.get(event.requestId) ?? 'other'
    resources[kind].requests++
    resources[kind].bytes += event.encodedDataLength
    requestTypes.delete(event.requestId)
  })
  cdp.on('Network.loadingFailed', event => {
    failedRequests++
    requestTypes.delete(event.requestId)
  })

  await page.addInitScript(() => {
    const samples = { lcp: null }
    Object.defineProperty(window, '__devCheckPaintTimings', { value: samples })
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) samples.lcp = entry.startTime
      }).observe({ type: 'largest-contentful-paint', buffered: true })
    } catch {
      // LCP is unavailable for some documents.
    }
  })

  const response = await page.goto(target.href, { waitUntil: 'commit', timeout: navigationTimeout })
  if (!response) return { error: 'connection' }
  if (new URL(page.url()).origin !== target.origin) return { error: 'redirect' }

  let incomplete = false
  await page.waitForLoadState('load', { timeout: navigationTimeout }).catch(error => {
    if (error.name !== 'TimeoutError') throw error
    incomplete = true
  })
  if (!incomplete) {
    // Give post-load rendering and web fonts a short, bounded observation window.
    await new Promise(resolve => setTimeout(resolve, 1200))
  }
  if (new URL(page.url()).origin !== target.origin) return { error: 'redirect' }

  const timing = await page.evaluate(() => {
    const navigation = performance.getEntriesByType('navigation')[0]
    if (!navigation) return null
    return {
      status: navigation.responseStatus,
      responseStart: navigation.responseStart,
      domContentLoaded: navigation.domContentLoadedEventEnd,
      load: navigation.loadEventEnd,
      redirects: navigation.redirectCount,
      protocol: navigation.nextHopProtocol,
      fcp: performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? null,
      lcp: window.__devCheckPaintTimings?.lcp ?? null,
    }
  })
  if (!timing) return { error: 'connection' }
  const { metrics: performanceMetrics } = await cdp.send('Performance.getMetrics')
  const cpu = Object.fromEntries(performanceMetrics.map(item => [item.name, item.value]))
  return { metrics: {
    measuredAt: new Date().toISOString(),
    status: timing.status || response.status(), protocol: timing.protocol, redirects: timing.redirects,
    ttfbMs: milliseconds(timing.responseStart),
    fcpMs: milliseconds(timing.fcp), lcpMs: milliseconds(timing.lcp),
    domContentLoadedMs: timing.domContentLoaded ? milliseconds(timing.domContentLoaded) : null,
    loadMs: timing.load ? milliseconds(timing.load) : null,
    scriptMs: milliseconds(cpu.ScriptDuration * 1000),
    layoutMs: milliseconds((cpu.LayoutDuration + cpu.RecalcStyleDuration + (cpu.PaintDuration ?? 0)) * 1000),
    resources, failedRequests, incomplete,
  } }
}

function send(response, status, result) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result))
}

let busy = false
const server = createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/measure') return send(response, 404, { error: 'browser' })
  const chunks = []
  let size = 0
  try {
    for await (const chunk of request) {
      size += chunk.length
      if (size > 4096) return send(response, 413, { error: 'no-site' })
      chunks.push(chunk)
    }
    const target = projectTarget(JSON.parse(Buffer.concat(chunks).toString('utf8')).url)
    if (!target) return send(response, 400, { error: 'no-site' })
    if (busy) return send(response, 200, { error: 'busy' })
    busy = true
    try {
      send(response, 200, await measure(target))
    } finally {
      busy = false
    }
  } catch {
    send(response, 400, { error: 'browser' })
  }
})
server.listen(3011, process.env.WEBSITE_BROWSER_BIND ?? '0.0.0.0')
