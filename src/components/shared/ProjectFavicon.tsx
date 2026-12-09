export function ProjectFavicon({ src, size = 16, lazy = false }: { src: string; size?: number; lazy?: boolean }) {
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
      onError={event => { event.currentTarget.hidden = true }}
    />
  )
}
