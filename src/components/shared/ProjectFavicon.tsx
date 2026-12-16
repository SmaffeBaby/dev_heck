import spiefConnectFavicon from '../../assets/spief-connect-favicon.svg?url&no-inline'

export function ProjectFavicon({ src, size = 16, lazy = false }: { src: string; size?: number; lazy?: boolean }) {
  const fallback = URL.parse(src)?.origin === 'https://spief-connect.app.devcheck.ru' ? spiefConnectFavicon : undefined
  return (
    <img
      key={src}
      className="project-favicon"
      src={src}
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
