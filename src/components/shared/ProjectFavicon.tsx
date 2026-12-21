import magnatFavicon from '../../assets/magnat-favicon.svg?url&no-inline'
import spiefConnectFavicon from '../../assets/spief-connect-favicon.svg?url&no-inline'

export function ProjectFavicon({ src, size = 16, lazy = false }: { src: string; size?: number; lazy?: boolean }) {
  const origin = URL.parse(src)?.origin
  const imageSrc = origin === 'https://192.168.10.250' ? magnatFavicon : src
  const fallback = origin === 'https://spief-connect.app.devcheck.ru' ? spiefConnectFavicon : undefined
  return (
    <img
      key={imageSrc}
      className="project-favicon"
      src={imageSrc}
      alt=""
      width={size}
      height={size}
      decoding="async"
      loading={lazy ? 'lazy' : undefined}
      referrerPolicy="no-referrer"
      onError={({ currentTarget: image }) => {
        if (fallback && image.getAttribute('src') !== fallback) {
          image.src = fallback
        } else {
          image.hidden = true
        }
      }}
    />
  )
}
