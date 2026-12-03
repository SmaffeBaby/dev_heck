import { ChevronDown, Download } from 'lucide-react'
import { useState } from 'react'
import type { CertificateCheck, TlsCertificate } from '../../types/shared/inventory'

import { certificateDate, certificatePeriod } from '../../utils/Dashboard/certificates'
import { groupByProject, type ProjectOrder } from '../../utils/shared/projectGroups'
import { ProjectOrderSelect } from '../shared/ProjectOrderSelect'
import { ProjectFilter } from '../shared/ProjectFilter'

function ProjectCertificates({ endpoints, checkedAt }: { endpoints: CertificateCheck[]; checkedAt: string }) {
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
              <time dateTime={certificate.validUntil}>{certificateDate.format(new Date(certificate.validUntil))} МСК</time>
            </p>
            <ul className="cert-sites" aria-label="Сайты с этим сертификатом">
              {sites.map(endpoint => (
                <li key={endpoint.url}>
                  <span>{endpoint.scope}</span>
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
              <li key={endpoint.url}><span>{endpoint.scope}</span><code>{endpoint.url}</code></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function CertificatesPanel({ endpoints, checkedAt }: { endpoints: CertificateCheck[]; checkedAt: string }) {
  const [order, setOrder] = useState<ProjectOrder>('asc')
  const [selected, setSelected] = useState('')
  const groups = groupByProject(endpoints, endpoint => ({ id: `${endpoint.environment}:${endpoint.projectName}`, label: endpoint.project }), order)

  return (
    <section className="certificates-section" aria-label="Сертификаты по проектам">
      <div className="certificate-toolbar">
        <ProjectFilter options={groups} selected={selected} onChange={setSelected} />
        <ProjectOrderSelect order={order} onChange={setOrder} />
      </div>
      {groups.filter(group => !selected || group.id === selected).map(group => (
        <section key={group.id} className="certificate-project" aria-label={group.label}>
          <h2>{group.label}</h2>
          <ProjectCertificates endpoints={group.items} checkedAt={checkedAt} />
        </section>
      ))}
      {!groups.length && <p className="dash-muted">HTTPS-адреса проектов не настроены.</p>}
    </section>
  )
}
