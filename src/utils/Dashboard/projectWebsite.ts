import type { CertificateCheck, Environment, Project } from '../../types/shared/inventory'
import { isProjectName } from '../shared/projectName'

export function projectWebsite(environment: Environment, project: Project, certificates: CertificateCheck[]) {
  if (project.publishedUrl) return { url: project.publishedUrl, label: 'Сайт' }
  const endpoints = certificates.filter(endpoint => endpoint.environment === environment && endpoint.projectName === project.name)
  const server = endpoints.find(endpoint => endpoint.scope === 'Сервер')
  const reachable = server?.certificate ? server : endpoints.find(endpoint => endpoint.certificate)
  if (reachable) return { url: reachable.url, label: 'Сайт' }

  if (environment === 'dev' && project.hasPreview && isProjectName(project.name)) {
    return { url: `/project-preview/${project.name}`, label: 'Превью' }
  }

  const configured = server ?? endpoints[0]
  return configured ? { url: configured.url, label: 'Сайт' } : undefined
}
