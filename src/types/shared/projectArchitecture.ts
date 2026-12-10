export type DomResourceKind = 'styles' | 'preload' | 'blockingScripts' | 'deferredScripts' | 'asyncScripts' | 'media' | 'lazy'

export interface DomEntry {
  path: string
  shell?: string | null
  kind: 'html' | 'framework'
  framework?: string
  resources: Partial<Record<DomResourceKind, { items: string[]; count: number }>>
}

export interface ArchitectureServiceDefinition {
  source: string
  image?: string
  buildContext?: string
  buildTarget?: string
  dockerfile?: string
  ports: string[]
  exposedPorts: string[]
  networks: string[]
  profiles: string[]
}

export interface ProjectArchitecture {
  folders: { path: string; description: string | null }[]
  services: string[]
  connections: { from: string; to: string; kind: 'proxy' | 'dependency' | 'static' | 'api' | 'serverFunction'; source: string; detail?: string }[]
  serviceDetails?: Record<string, ArchitectureServiceDefinition[]>
  partial: boolean
  dom?: DomEntry[]
}
