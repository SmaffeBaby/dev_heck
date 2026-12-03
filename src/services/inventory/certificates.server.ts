import { X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import { connect } from 'node:tls'
import type { CertificateCheck, CertificateEndpoint } from '../../types/shared/inventory'

const endpoints: CertificateEndpoint[] = [
  { project: 'Magnat', projectName: 'magnat', scope: 'Сервер', environment: 'crm', url: 'https://192.168.10.250' },
  { project: 'Photobank', projectName: 'photobank', scope: 'Сервер', environment: 'dev', url: 'https://192.168.10.250:8443' },
  { project: 'SPIEF Connect', projectName: 'spief_connect', scope: 'Сервер', environment: 'dev', url: 'https://192.168.10.250:8444' },
  { project: 'Magnat', projectName: 'magnat', scope: 'Локально', environment: 'crm', url: 'https://192.168.10.162:3003' },
  { project: 'Photobank', projectName: 'photobank', scope: 'Локально', environment: 'dev', url: 'https://192.168.10.162:3004' },
  { project: 'SPIEF Connect', projectName: 'spief_connect', scope: 'Локально', environment: 'dev', url: 'https://192.168.10.162:3005' },
  { project: 'dev_check', projectName: 'dev_check', scope: 'Локально', environment: null, url: 'https://192.168.10.162:3006' },
]

function checkEndpoint(endpoint: CertificateEndpoint): Promise<CertificateCheck> {
  const { hostname, port } = new URL(endpoint.url)
  const ipAddress = isIP(hostname) !== 0
  const unavailable = { ...endpoint, certificate: null, matchesAddress: null }

  return new Promise(resolve => {
    // Observe the certificate without depending on which private CAs Node trusts.
    // This connection performs a TLS handshake only and sends no application data.
    const socket = connect({
      host: hostname,
      port: Number(port || 443),
      servername: ipAddress ? undefined : hostname,
      rejectUnauthorized: false,
    })
    const timeout = setTimeout(() => finish(unavailable), 4000)
    let done = false

    function finish(result: CertificateCheck) {
      if (done) return
      done = true
      clearTimeout(timeout)
      socket.destroy()
      resolve(result)
    }

    socket.once('error', () => finish(unavailable))
    socket.once('close', () => finish(unavailable))
    socket.once('secureConnect', () => {
      try {
        const peer = socket.getPeerCertificate()
        if (!peer.raw) return finish(unavailable)
        const cert = new X509Certificate(peer.raw)
        const address = ipAddress ? cert.checkIP(hostname) : cert.checkHost(hostname)
        finish({
          ...endpoint,
          matchesAddress: address !== undefined,
          certificate: {
            issuer: cert.issuer.replaceAll('\n', ', '),
            addresses: cert.subjectAltName ?? cert.subject.replaceAll('\n', ', '),
            validFrom: cert.validFromDate.toISOString(),
            validUntil: cert.validToDate.toISOString(),
            fingerprint: cert.fingerprint256,
            pem: cert.toString(),
          },
        })
      } catch {
        finish(unavailable)
      }
    })
  })
}

export function readCertificates() {
  return Promise.all(endpoints.map(checkEndpoint))
}
