import { GlassButton } from '../liquid-glass/glass-button'
import { useQuery } from '@tanstack/react-query'
import { Gauge, RotateCw, Timer } from 'lucide-react'
import { projectWebsiteMetricsQuery } from '../../queries/project'
import type { Environment } from '../../types/shared/inventory'
import type { WebsiteMetricsResult, WebsiteResourceKind } from '../../types/shared/projectWebsiteMetrics'
import { bytes } from '../../utils/shared/formatBytes'
import { magnitude } from '../../utils/shared/formatNumbers'

const measureTime = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'medium' })
const errors: Record<Extract<WebsiteMetricsResult, { error: string }>['error'], string> = {
  'no-site': 'Адрес сайта для замера недоступен.',
  timeout: 'Страница не открылась за время замера.',
  tls: 'Панель не смогла проверить TLS-сертификат сайта.',
  connection: 'Браузер не смог открыть страницу.',
  browser: 'Браузер для замера сейчас недоступен.',
  busy: 'Браузер уже выполняет другой замер. Повторите через несколько секунд.',
  redirect: 'Сайт перенаправил браузер на другой адрес.',
}

const resourceLabels: Record<WebsiteResourceKind, string> = {
  document: 'Документ',
  css: 'CSS',
  javascript: 'JavaScript',
  fonts: 'Шрифты',
  images: 'Изображения',
  other: 'Прочие ресурсы',
}
const resourceKinds = Object.keys(resourceLabels) as WebsiteResourceKind[]

function duration(value: number | null) {
  if (value === null || !Number.isFinite(value)) return '—'
  return value >= 1000 ? `${magnitude.format(value / 1000)} с` : `${magnitude.format(value)} мс`
}

export function ProjectWebsiteMetrics({ environment, project, url }: {
  environment: Environment
  project: string
  url?: string
}) {
  const { data, isFetching, isError, refetch } = useQuery(projectWebsiteMetricsQuery(environment, project, url))
  const metrics = data && 'metrics' in data && data.metrics?.resources ? data.metrics : undefined
  const error = data && 'error' in data ? errors[data.error]
    : isError || (data && !metrics) ? 'Не удалось получить браузерные метрики. Обновите страницу и повторите замер.' : undefined
  const resourceTotal = metrics && Object.values(metrics.resources).reduce(
    (total, resource) => ({ requests: total.requests + resource.requests, bytes: total.bytes + resource.bytes }),
    { requests: 0, bytes: 0 },
  )

  return (
    <section className="project-info-card dash-section project-website-metrics" aria-labelledby="website-metrics-heading">
      <div className="website-metrics-heading">
        <h2 id="website-metrics-heading"><Gauge size={18} aria-hidden="true" /> Скорость сайта</h2>
        <GlassButton size="sm" pull={false} type="button" className="refresh-button" disabled={!url || isFetching} onClick={() => void refetch()}>
          <RotateCw size={15} className={isFetching ? 'spin' : undefined} aria-hidden="true" />
          {isFetching ? 'Замеряем…' : 'Обновить метрики'}
        </GlassButton>
      </div>
      {!url && <p className="website-metrics-feedback dash-muted">Замер доступен после публикации сайта.</p>}
      {isFetching && <p className="website-metrics-feedback dash-muted" role="status">Открываем страницу в Chromium и измеряем загрузку…</p>}
      {error && !isFetching && <p className="dash-alert website-metrics-feedback" role="alert">{error}</p>}
      {metrics && resourceTotal && (
        <>
          <dl className="website-metrics-grid">
            <div className="website-metric-primary"><dt>Загрузка страницы (load)</dt><dd>{duration(metrics.loadMs)}</dd></div>
            <div className="website-metric-primary"><dt>Основной контент (LCP)</dt><dd>{duration(metrics.lcpMs)}</dd></div>
            <div><dt>Первое содержимое (FCP)</dt><dd>{duration(metrics.fcpMs)}</dd></div>
            <div><dt>Готовность DOM</dt><dd>{duration(metrics.domContentLoadedMs)}</dd></div>
            <div><dt>До ответа (TTFB)</dt><dd>{duration(metrics.ttfbMs)}</dd></div>
          </dl>
          <div className="website-metrics-resources">
            <h3>Ресурсы <small>{resourceTotal.requests} · {bytes(resourceTotal.bytes)}</small></h3>
            <dl className="website-resource-grid">
              {resourceKinds.map(kind => (
                <div key={kind}>
                  <dt>{resourceLabels[kind]}</dt>
                  <dd>{metrics.resources[kind].requests} <span>· {bytes(metrics.resources[kind].bytes)}</span></dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="website-metrics-detail">
            <dl aria-label="Выполнение и ответ браузера">
              <div><dt>Выполнение JavaScript</dt><dd>{duration(metrics.scriptMs)}</dd></div>
              <div><dt>Стили и расположение</dt><dd>{duration(metrics.layoutMs)}</dd></div>
              <div><dt>HTTP-статус</dt><dd className="website-metric-status" data-status={Math.floor(metrics.status / 100)}>{metrics.status}</dd></div>
              {metrics.protocol && <div><dt>Протокол</dt><dd>{metrics.protocol === 'h2' ? 'HTTP/2' : metrics.protocol === 'h3' ? 'HTTP/3' : metrics.protocol}</dd></div>}
              <div><dt>Переходы</dt><dd>{metrics.redirects}</dd></div>
            </dl>
            <time dateTime={metrics.measuredAt}><Timer size={14} aria-hidden="true" /> {measureTime.format(new Date(metrics.measuredAt))} МСК</time>
          </div>
          {metrics.incomplete && <p className="website-metrics-feedback dash-muted" role="status">Браузер не дождался события load. Показаны доступные метрики.</p>}
          {metrics.failedRequests > 0 && <p className="website-metrics-feedback dash-muted">Не загрузилось запросов: {metrics.failedRequests}.</p>}
        </>
      )}
    </section>
  )
}
