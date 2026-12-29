export type Environment = 'dev' | 'crm'

export interface Disk {
  path: string
  totalBytes: number
  usedBytes: number
  freeBytes: number
}

export type StorageCategory = 'project' | 'backups' | 'trash' | 'logs' | 'users' | 'system' | 'other' | 'swap'
  | 'dockerImages' | 'dockerVolumes' | 'dockerContainers' | 'dockerCache' | 'dockerOther'

export interface StorageEntry {
  category: StorageCategory
  project: string | null
  bytes: number
}

export interface BackupEntry {
  deleteId?: string
  directory?: boolean
  fileCount?: number
  path: string
  project: string | null
  bytes: number
}

export interface DiskStorage {
  partial: boolean
  entries: StorageEntry[]
  backupCount: number
  backups: BackupEntry[]
}

export interface Component {
  name: string
  path: string
  diskBytes: number | null
  stack: string[]
}

export interface Service {
  state?: string
  name: string
  image: string
  memoryBytes: number | null
  ports: Record<string, { HostIp: string; HostPort: string }[] | null>
}

export interface TechnologySources {
  manifests: string[]
  containers: string[]
  packages?: string[]
  sections?: string[]
}

export interface Project extends Component {
  managedDeployment?: boolean
  hasPreview: boolean
  publishedUrl?: string
  diskPartial: boolean
  containerDiskImages?: { name: string; bytes: number }[] | null
  diskDirectories?: { name: string; bytes: number }[]
  containerDiskBytes?: number | null
  memoryBytes: number | null
  memoryPartial: boolean
  components: Component[]
  services: Service[]
  technologySources: Record<string, TechnologySources>
}

export interface Host {
  id: Environment
  label: string
  hostname: string
  available: boolean
  disks: Disk[]
  storage?: Record<string, DiskStorage | null>
  memory: { totalBytes: number; usedBytes: number } | null
  cpuInfo?: { cores: number | null; frequencyMHz: number | null }
  cpuPercent: number | null
  dockerPortsAvailable: boolean
  projects: Project[]
}

export interface CertificateEndpoint {
  project: string
  projectName: string
  scope: 'Сервер' | 'Локально'
  environment: Environment | null
  url: string
}

export interface TlsCertificate {
  issuer: string
  addresses: string
  validFrom: string
  validUntil: string
  fingerprint: string
  pem: string
}

export interface CertificateCheck extends CertificateEndpoint {
  certificate: TlsCertificate | null
  matchesAddress: boolean | null
}

export interface Inventory {
  updatedAt: string
  hosts: Host[]
  certificates: CertificateCheck[]
}
