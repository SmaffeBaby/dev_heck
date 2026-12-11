export interface ReleaseStorageEntry {
  name: string
  bytes: number | null
}

export interface ProjectRelease {
  version: string
  current: boolean
  directory: ReleaseStorageEntry | null
  images: ReleaseStorageEntry[]
}

export interface ProjectReleaseStorage {
  releases: ProjectRelease[]
  caches: (ReleaseStorageEntry & { approximate: boolean })[]
  imagesAvailable: boolean
  buildkitAvailable: boolean
}
