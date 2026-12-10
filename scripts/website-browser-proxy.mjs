import { lookup } from 'node:dns/promises'
import { createServer } from 'node:http'
import { BlockList, connect, isIP } from 'node:net'

const privateAddresses = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) privateAddresses.addSubnet(address, prefix)

const globalIPv6 = new BlockList()
globalIPv6.addSubnet('2000::', 3, 'ipv6')
for (const [address, prefix] of [['2001::', 32], ['2001:10::', 28], ['2001:db8::', 32], ['2002::', 16]]) {
  privateAddresses.addSubnet(address, prefix, 'ipv6')
}

export function projectTarget(value) {
  const url = typeof value === 'string' && value.length < 2048 ? URL.parse(value) : null
  if (url?.protocol !== 'https:' || url.username || url.password) return null
  if (/^[a-z][a-z0-9-]*\.app\.devcheck\.ru$/.test(url.hostname) && !url.port) return url
  if (url.hostname === '192.168.10.250' && (!url.port || Number(url.port) >= 1024)) return url
  if (url.hostname === '192.168.10.162' && [3003, 3004, 3005].includes(Number(url.port))) return url
  return null
}

async function connectionAddress(host, port, target) {
  if (host === target.hostname && port === Number(target.port || 443) && isIP(host) === 4) return host
  const addresses = await lookup(host, { all: true })
  return addresses.find(({ address, family }) => family === 4
    ? !privateAddresses.check(address)
    : globalIPv6.check(address, 'ipv6') && !privateAddresses.check(address, 'ipv6'))?.address
}

export async function startBrowserProxy(target) {
  const sockets = new Set()
  const server = createServer((_request, response) => response.writeHead(403).end())
  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  server.on('connect', async (request, socket, head) => {
    socket.on('error', () => socket.destroy())
    try {
      const authority = URL.parse(`https://${request.url}`)
      if (!authority || authority.username || authority.password || authority.pathname !== '/') throw new Error('Invalid authority')
      const host = authority.hostname.replace(/^\[|\]$/g, '')
      const port = Number(authority.port || 443)
      if (port !== 443 && !(host === target.hostname && port === Number(target.port))) throw new Error('Port denied')
      const address = await connectionAddress(host, port, target)
      if (!address || socket.destroyed) throw new Error('Address denied')
      const upstream = connect({ host: address, port })
      upstream.on('error', () => socket.destroy())
      socket.on('close', () => upstream.destroy())
      upstream.once('connect', () => {
        socket.write('HTTP/1.1 200 Connection established\r\n\r\n')
        if (head.length) upstream.write(head)
        socket.pipe(upstream).pipe(socket)
      })
    } catch {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close() {
      server.close()
      for (const socket of sockets) socket.destroy()
    },
  }
}
