export const projectNamePattern = String.raw`[a-z][a-z0-9]*(?:[\-_][a-z0-9]+)*`
const projectNameRegex = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/

export function isProjectName(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 2 && value.length <= 48 && value === value.trim() && projectNameRegex.test(value)
}
