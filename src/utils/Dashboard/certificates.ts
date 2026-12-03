import type { CertificateCheck, TlsCertificate } from '../../types/shared/inventory'

export const certificateDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

export function certificatePeriod(certificate: TlsCertificate, checkedAt: string) {
  if (checkedAt < certificate.validFrom) return 'Срок ещё не начался'
  if (checkedAt >= certificate.validUntil) return 'Срок истёк'
  return null
}

export function endpointLabel(endpoint: CertificateCheck) {
  return `${endpoint.project} · ${endpoint.scope}`
}
