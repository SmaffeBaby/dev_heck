import { ChevronDown, Download, ShieldCheck } from 'lucide-react'
import type { CertificateCheck, TlsCertificate } from '../lib/inventory-types'

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function certificatePeriod(certificate: TlsCertificate, checkedAt: string) {
  if (checkedAt < certificate.validFrom) return 'Срок ещё не начался'
  if (checkedAt >= certificate.validUntil) return 'Срок истёк'
  return null
}

function endpointLabel(endpoint: CertificateCheck) {
  return `${endpoint.project} · ${endpoint.scope}`
}

export function CertificatesPanel({ endpoints, checkedAt }: { endpoints: CertificateCheck[]; checkedAt: string }) {
  const groups = new Map<string, { certificate: TlsCertificate; sites: CertificateCheck[] }>()
  for (const endpoint of endpoints) {
    const certificate = endpoint.certificate
    if (!certificate) continue
    let group = groups.get(certificate.fingerprint)
    if (!group) {
      group = { certificate, sites: [] }
      groups.set(certificate.fingerprint, group)
    }
    group.sites.push(endpoint)
  }
  const unavailable = endpoints.filter(endpoint => !endpoint.certificate)

  return (
    <section id="certificates" aria-labelledby="certificates-title" className="dash-section certificates-section">
      <h2 id="certificates-title"><ShieldCheck size={19} /> TLS-сертификаты</h2>
      <div className="cert-grid">
        {[...groups.values()].map(({ certificate, sites }) => {
          const periodError = certificatePeriod(certificate, checkedAt)
          const filename = `tls-${certificate.fingerprint.replaceAll(':', '').slice(0, 12).toLowerCase()}.crt`
          const href = `data:application/x-pem-file,${encodeURIComponent(certificate.pem)}`
          return (
            <section key={certificate.fingerprint} className="cert-card">
              <div className="cert-card-heading">
                <div>
                  <h3>{certificate.addresses || 'Сертификат HTTPS'}</h3>
                  <p>{certificate.issuer}</p>
                </div>
                <a className="cert-download" href={href} download={filename}><Download size={15} /> Скачать .crt</a>
              </div>
              <p className="cert-dates">
                {periodError ? <strong>{periodError}</strong> : 'Действует до'}{' '}
                <time dateTime={certificate.validUntil}>{dateFormat.format(new Date(certificate.validUntil))} МСК</time>
              </p>
              <ul className="cert-sites" aria-label="Сайты с этим сертификатом">
                {sites.map(endpoint => (
                  <li key={endpoint.url}>
                    <span>{endpointLabel(endpoint)}</span>
                    <a href={endpoint.url} target="_blank" rel="noreferrer">{endpoint.url}</a>
                    {endpoint.matchesAddress === false && <small>Адрес не совпадает с сертификатом</small>}
                  </li>
                ))}
              </ul>
              <details className="volume-details">
                <summary>Отпечаток SHA-256 <ChevronDown size={14} /></summary>
                <code className="cert-fingerprint">{certificate.fingerprint}</code>
              </details>
            </section>
          )
        })}
        {unavailable.length > 0 && (
          <section className="cert-card">
            <h3>Сертификат недоступен</h3>
            <ul className="cert-sites">
              {unavailable.map(endpoint => (
                <li key={endpoint.url}><span>{endpointLabel(endpoint)}</span><code>{endpoint.url}</code></li>
              ))}
            </ul>
          </section>
        )}
        {endpoints.length === 0 && <p className="dash-muted">HTTPS-адреса для этого окружения не настроены.</p>}
      </div>
    </section>
  )
}
