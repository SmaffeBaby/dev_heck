import { Code2 } from 'lucide-react'
import { useState } from 'react'
import type { TechnologySources } from '../../types/shared/inventory'
import type { Technology } from '../../utils/Project/projectStack'

function TechnologyLogo({ logo }: { logo?: Technology['logo'] }) {
  const image = typeof logo === 'string' ? logo : logo && `https://cdn.simpleicons.org/${logo.slug}`
  const [unavailable, setUnavailable] = useState<string>()
  const available = !!image && unavailable !== image
  const color = available && typeof logo === 'object' ? Number.parseInt(logo.hex, 16) : 0
  const lightLogo = 0.213 * (color >> 16) + 0.715 * ((color >> 8) & 255) + 0.072 * (color & 255) > 155

  return (
    <span className={`technology-logo${lightLogo ? ' on-dark' : ''}`} aria-hidden="true">
      {available ? (
        <img
          src={image}
          alt=""
          width="26"
          height="26"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setUnavailable(image)}
          ref={node => {
            if (node?.complete && !node.naturalWidth) setUnavailable(image)
          }}
        />
      ) : <Code2 size={23} />}
    </span>
  )
}

export function TechnologyCard({ name, tech, usage, sources }: { name: string; tech: Technology; usage: string; sources?: TechnologySources }) {
  const packages = sources?.packages?.filter(dependency => dependency !== name).join(', ')

  return (
    <article className="technology-card">
      <div className="technology-title">
        <TechnologyLogo logo={tech.logo} />
        <div>
          <h3>{name}</h3>
          {packages && <code>{packages}</code>}
          <p>{usage}</p>
        </div>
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
