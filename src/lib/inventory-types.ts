export type Environment = 'dev' | 'crm'

export interface Disk {
  path: string
  totalBytes: number
  usedBytes: number
  freeBytes: number
}

export interface Component {
  name: string
  path: string
  diskBytes: number | null
  stack: string[]
}

export interface Service {
  name: string
  image: string
  memoryBytes: number | null
}

export interface Project extends Component {
  diskPartial: boolean
  memoryBytes: number | null
  memoryPartial: boolean
  components: Component[]
  services: Service[]
}

export interface Host {
  id: Environment
  label: string
  hostname: string
  available: boolean
  disks: Disk[]
  memory: { totalBytes: number; usedBytes: number } | null
  projects: Project[]
}

export interface Inventory {
  updatedAt: string
  hosts: Host[]
}
