import type { Disk, Environment, Project } from '../../types/shared/inventory'

export type Selection = 'all' | Environment
export type Sort = 'name' | 'diskBytes' | 'memoryBytes'

export function totalDisk(disks: Disk[]) {
  return disks.reduce((total, disk) => ({
    totalBytes: total.totalBytes + disk.totalBytes,
    usedBytes: total.usedBytes + disk.usedBytes,
    freeBytes: total.freeBytes + disk.freeBytes,
  }), { totalBytes: 0, usedBytes: 0, freeBytes: 0 })
}

export function matches(project: Project, query: string) {
  const names = [project.name, ...project.stack, ...project.components.flatMap(component => [component.name, ...component.stack])]
  return names.some(name => name.toLowerCase().includes(query))
}

export function compareProjects(a: Project, b: Project, sort: Sort) {
  if (sort === 'name') return a.name.localeCompare(b.name)
  return (b[sort] ?? -1) - (a[sort] ?? -1) || a.name.localeCompare(b.name)
}
