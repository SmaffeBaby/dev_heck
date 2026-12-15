import type { Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

const calculation = 'Одинаковые образы учтены один раз. Общие слои разных образов могут учитываться повторно. Внешние тома и кэш сборки исключены.'

export function ProjectDiskSize({ project, showDetails = false }: {
  project: Project
  showDetails?: boolean
}) {
  const { diskBytes, diskPartial, containerDiskBytes } = project
  const total = diskBytes !== null && containerDiskBytes != null ? diskBytes + containerDiskBytes : null
  const approximate = total !== null && (containerDiskBytes !== 0 || diskPartial)
  const note = total === null
    ? 'Нет сохранённого замера полного размера.'
    : diskPartial
      ? 'Каталог учтён частично.'
      : 'Каталог / всего с образами и слоями записи.'
  const tooltip = total === null ? note : `${note} ${calculation}`

  return (
    <>
      <span className={showDetails ? 'summary-number project-disk-number' : 'project-disk-number'} title={showDetails ? undefined : tooltip}>
        <span>{diskPartial ? '≥ ' : ''}{bytes(diskBytes)}</span>
        <span>/ {approximate ? '≈ ' : ''}{bytes(total)}</span>
      </span>
      {showDetails && <p title={calculation}>{note}</p>}
    </>
  )
}
