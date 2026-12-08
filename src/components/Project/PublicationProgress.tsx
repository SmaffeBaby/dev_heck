import { Check, CircleAlert, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { publicationDnsInterval, publicationIsActive, type PublicationStatus } from '../../types/shared/publication'

const phaseLabels = {
  preparing: 'Настраиваем DNS в Timeweb',
  dns: 'Ждём распространения DNS',
  publishing: 'Публикуем страницу',
  https: 'Ждём сертификат HTTPS',
  published: 'Сайт опубликован',
  error: 'Публикация остановлена',
}

export function PublicationProgress({ publication }: { publication: PublicationStatus }) {
  const { phase, nextCheckAt } = publication
  const waiting = (phase === 'dns' || phase === 'https') && nextCheckAt !== null
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!waiting) return
    const update = () => setNow(Date.now())
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [waiting, nextCheckAt])

  const seconds = waiting ? Math.max(0, Math.min(60, Math.ceil((nextCheckAt - now) / 1000))) : 0
  const active = publicationIsActive(publication)
  const Icon = phase === 'published' ? Check : phase === 'error' ? CircleAlert : LoaderCircle

  return (
    <div className="publication-chip" data-phase={phase}>
      {active && <progress className="publication-chip-progress" aria-label="Интервал до следующей проверки"
        max={publicationDnsInterval / 1000} value={seconds > 0 ? publicationDnsInterval / 1000 - seconds : undefined} />}
      <Icon aria-hidden="true" size={16} className={active ? 'spin' : undefined} />
      <span role="status">{phaseLabels[phase]}</span>
      {waiting && seconds > 0 && <small>Проверка через {seconds} с</small>}
    </div>
  )
}
