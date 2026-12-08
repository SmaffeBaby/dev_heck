import { get } from 'node:https'
import { Readable } from 'node:stream'
import { parse, type DefaultTreeAdapterTypes } from 'parse5'
import { projectWebsite } from '../../utils/Dashboard/projectWebsite'
import type { Inventory } from '../../types/shared/inventory'
import { magnatCa, magnatOrigin } from './magnatCa.server'

export interface ProjectWebsiteMetadata {
  favicon: string
  description?: string
}

const MAX_HTML_BYTES = 192 * 1024
const METADATA_TTL = 5 * 60_000
const cache = new Map<string, { expiresAt: number; value: Promise<ProjectWebsiteMetadata> }>()

function fetchHtml(url: URL, signal: AbortSignal): Promise<Response> {
  const requestHeaders = { Accept: 'text/html' }
  if (url.origin !== magnatOrigin) return fetch(url, { signal, redirect: 'manual', headers: requestHeaders })

  // Use the private CA only for Magnat and keep normal hostname and chain verification.
  return new Promise((resolve, reject) => {
    get(url, { signal, headers: requestHeaders, ca: magnatCa, agent: false }, response => {
      const { statusCode = 500, headers: responseHeaders } = response
      const contentType = responseHeaders['content-type']
      const { location } = responseHeaders
      const headers = new Headers()
      if (contentType) headers.set('content-type', contentType)
      if (location) headers.set('location', location)
      if (statusCode === 204 || statusCode === 304) {
        response.resume()
        resolve(new Response(null, { status: statusCode, headers }))
      } else {
        // Node and DOM types describe the same runtime Web Stream with different typings.
        const body = Readable.toWeb(response) as unknown as ReadableStream<Uint8Array>
        resolve(new Response(body, { status: statusCode, headers }))
      }
    }).on('error', reject)
  })
}

async function readHtml(url: URL) {
  const signal = AbortSignal.timeout(url.origin === magnatOrigin ? 8000 : 3000)
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await fetchHtml(url, signal)
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      const location = response.headers.get('location')
      if (!location) return
      const next = sameOriginUrl(location, url)
      if (!next) return
      url = next
      continue
    }

    const reader = response.body?.getReader()
    if (!reader) return
    try {
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) return
      const decoder = new TextDecoder()
      let html = ''
      let remaining = MAX_HTML_BYTES
      while (remaining > 0) {
        const { done, value } = await reader.read()
        if (done) break
        html += decoder.decode(value.subarray(0, remaining), { stream: true })
        remaining -= value.length
      }
      return { html: html + decoder.decode(), url }
    } finally {
      await reader.cancel().catch(() => undefined)
    }
  }
}

function childElements(node: DefaultTreeAdapterTypes.ParentNode) {
  return node.childNodes.filter((child): child is DefaultTreeAdapterTypes.Element => 'tagName' in child)
}

function attribute(element: DefaultTreeAdapterTypes.Element, name: string) {
  return element.attrs.find(attr => attr.name === name)?.value
}

function sameOriginUrl(value: string, base: URL) {
  try {
    const url = new URL(value, base)
    if (url.origin === base.origin && !url.username && !url.password) return url
  } catch {
    // Invalid metadata can be ignored without affecting other projects.
  }
}

export function parseWebsiteMetadata(html: string, url: URL): ProjectWebsiteMetadata {
  const root = childElements(parse(html)).find(node => node.tagName === 'html')
  const head = root && childElements(root).find(node => node.tagName === 'head')
  const elements = head ? childElements(head) : []
  const baseHref = elements.filter(node => node.tagName === 'base').map(node => attribute(node, 'href')).find(Boolean)
  const base = (baseHref && sameOriginUrl(baseHref, url)) || url
  const descriptions = new Map<string, string>()
  let favicon: URL | undefined
  let touchIcon: URL | undefined

  for (const element of elements) {
    if (element.tagName === 'meta') {
      const field = (attribute(element, 'name') || attribute(element, 'property'))?.trim().toLowerCase()
      const content = attribute(element, 'content')?.replace(/\s+/gu, ' ').trim()
      if (field && content && !descriptions.has(field)) descriptions.set(field, content)
    }
    if (element.tagName === 'link') {
      const rel = attribute(element, 'rel')?.toLowerCase().split(/\s+/u) ?? []
      const href = attribute(element, 'href')?.trim()
      if (href && rel.includes('icon')) favicon ??= sameOriginUrl(href, base)
      if (href && (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed'))) {
        touchIcon ??= sameOriginUrl(href, base)
      }
    }
  }

  const description = ['description', 'discription', 'og:description', 'twitter:description']
    .map(field => descriptions.get(field)).find(Boolean)
  return {
    favicon: (favicon ?? touchIcon ?? new URL('/favicon.ico', url)).href,
    description: description && (description.length > 360 ? description.slice(0, 359).trimEnd() + '…' : description),
  }
}

function getMetadata(url: URL) {
  const key = url.href
  const now = Date.now()
  const cached = cache.get(key)
  if (cached && cached.expiresAt > now) return cached.value
  for (const [address, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(address)
  }

  const entry = {
    expiresAt: now + METADATA_TTL,
    value: readHtml(url).then(page => page && parseWebsiteMetadata(page.html, page.url)).catch(() => undefined).then(metadata => {
      if (metadata) return metadata
      entry.expiresAt = Date.now() + 30_000
      return { favicon: new URL('/favicon.ico', url).href }
    }),
  }
  cache.set(key, entry)
  return entry.value
}

export async function readProjectWebsiteMetadata(inventory: Inventory) {
  const sites = new Map<string, URL>()
  for (const host of inventory.hosts) {
    for (const project of host.projects) {
      // Use only addresses supplied by the inventory and certificate configuration.
      const website = projectWebsite(host.id, project, inventory.certificates)
      if (website?.label === 'Сайт') {
        const url = URL.parse(website.url)
        if (url?.protocol === 'https:' && !url.username && !url.password) sites.set(website.url, url)
      }
    }
  }

  const entries = [...sites]
  const results: Record<string, ProjectWebsiteMetadata> = {}
  for (let index = 0; index < entries.length; index += 8) {
    await Promise.all(entries.slice(index, index + 8).map(async ([site, url]) => {
      results[site] = await getMetadata(url)
    }))
  }
  return results
}
