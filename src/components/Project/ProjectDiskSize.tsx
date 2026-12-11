import { useQuery } from '@tanstack/react-query'
import { projectContainerDiskQuery } from '../../queries/project'
import type { Environment, Project } from '../../types/shared/inventory'
import { bytes } from '../../utils/shared/formatBytes'

const calculation = 'Одинаковые образы учтены один раз. Общие слои разных образов могут учитываться повторно. Внешние тома и кэш сборки исключены.'

export function ProjectDiskSize({ project, environment, showDetails = false }: {
  project: Project
  environment: Environment
  showDetails?: boolean
}) {
  const { diskBytes, diskPartial } = project
  const { data: containerBytes, isPending } = useQuery({
    ...projectContainerDiskQuery(environment, project.name),
    enabled: diskBytes !== null,
  })
  const total = diskBytes !== null && containerBytes !== undefined ? diskBytes + containerBytes : null
  const loading = diskBytes !== null && isPending
  const approximate = total !== null && (containerBytes !== 0 || diskPartial)
  const note = loading
    ? 'Измеряем размер контейнеров…'
    : total === null
      ? 'Общий размер недоступен.'
      : diskPartial
        ? 'Каталог учтён частично.'
        : 'Каталог / всего с образами и слоями записи.'
  const tooltip = total === null ? note : `${note} ${calculation}`

  return (
    <>
      <span className={showDetails ? 'summary-number project-disk-number' : 'project-disk-number'} title={showDetails ? undefined : tooltip}>
        <span>{diskPartial ? '≥ ' : ''}{bytes(diskBytes)}</span>
        <span>/ {approximate ? '≈ ' : ''}{loading ? '…' : bytes(total)}</span>
      </span>
      {showDetails && <p title={calculation}>{note}</p>}
    </>
  )
}
