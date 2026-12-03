import { Code2, Flame } from 'lucide-react'
import type { TechnologySources } from '../../types/shared/inventory'
import type { Technology } from '../../utils/Project/projectStack'

export function TechnologyCard({ name, tech, usage, sources }: { name: string; tech: Technology; usage: string; sources?: TechnologySources }) {
  const logo = tech.logo
  const Fallback = name === 'Nitro' ? Flame : Code2
  const color = logo ? Number.parseInt(logo.hex, 16) : 0
  const lightLogo = 0.213 * (color >> 16) + 0.715 * ((color >> 8) & 255) + 0.072 * (color & 255) > 155

  return (
    <article className="technology-card">
      <div className="technology-title">
        <span className={`technology-logo${lightLogo ? ' on-dark' : ''}`} aria-hidden="true" style={logo ? { color: `#${logo.hex}` } : undefined}>
          {logo ? <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d={logo.path} /></svg> : <Fallback size={23} />}
        </span>
        <div><h3>{name}</h3><p>{usage}</p></div>
      </div>
      {!!sources?.manifests.length && (
        <div className="technology-sources">
          <span>Манифесты</span>
          <ul>{sources.manifests.map(file => <li key={file}><code>{file}</code></li>)}</ul>
        </div>
      )}
      {!!sources?.containers.length && (
        <details className="technology-containers">
          <summary>Контейнеры <span>{sources.containers.length}</span></summary>
          <ul>{sources.containers.map(container => <li key={container}><code>{container}</code></li>)}</ul>
        </details>
      )}
    </article>
  )
}
