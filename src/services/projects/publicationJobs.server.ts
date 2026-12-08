import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { publicProjectLabel } from '../../utils/Project/publication'
import { publicationIsActive, type PublicationPhase, type PublicationStatus } from '../../types/shared/publication'

interface PublicationJob extends PublicationStatus {
  name: string
  slug: string
  leaseUntil: number
}

const store = join(dirname(process.env.MACHINE_HISTORY_FILE ?? '.data/machine-history.json'), 'publications.sqlite')
const columns = 'slug, name, phase, started_at AS startedAt, next_check_at AS nextCheckAt, lease_until AS leaseUntil, error'
let database: DatabaseSync | undefined

function db() {
  if (database) return database
  mkdirSync(dirname(store), { recursive: true })
  const connection = new DatabaseSync(store, { timeout: 1000 })
  try {
    connection.exec(`
      CREATE TABLE IF NOT EXISTS publications (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phase TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        next_check_at INTEGER,
        lease_until INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS publication_due ON publications(next_check_at, lease_until);
    `)
  } catch (error) {
    connection.close()
    throw error
  }
  database = connection
  return connection
}

function readJob(slug: string): PublicationJob | undefined {
  return db().prepare(`SELECT ${columns} FROM publications WHERE slug = ?`).get(slug) as PublicationJob | undefined
}

function view(job: PublicationJob): PublicationStatus {
  const { phase, startedAt, nextCheckAt, error } = job
  return { phase, startedAt, nextCheckAt, error }
}

export function publicationStatus(name: string) {
  const job = readJob(publicProjectLabel(name))
  return job?.name === name ? view(job) : null
}

export function enqueuePublication(name: string, now = Date.now()) {
  const slug = publicProjectLabel(name)
  db().prepare(`
    INSERT INTO publications (slug, name, phase, started_at, next_check_at)
    VALUES (?, ?, 'preparing', ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      name = excluded.name, phase = excluded.phase, started_at = excluded.started_at,
      next_check_at = excluded.next_check_at, lease_until = 0, error = NULL
    WHERE publications.phase IN ('published', 'error')
  `).run(slug, name, now, now)
  const job = readJob(slug)
  return job?.name === name ? view(job) : null
}

export function forgetPublication(name: string) {
  db().prepare('DELETE FROM publications WHERE slug = ? AND name = ?').run(publicProjectLabel(name), name)
}

export function claimPublication(now = Date.now()) {
  return db().prepare(`
    UPDATE publications SET lease_until = ?
    WHERE slug = (
      SELECT slug FROM publications
      WHERE next_check_at <= ? AND lease_until <= ?
      ORDER BY next_check_at, slug LIMIT 1
    )
    RETURNING ${columns}
  `).get(now + 120_000, now, now) as PublicationJob | undefined
}

export function completePublicationStep(
  job: PublicationJob,
  phase: PublicationPhase,
  nextCheckAt = Date.now(),
  error: string | null = null,
) {
  db().prepare(`
    UPDATE publications
    SET phase = ?, next_check_at = ?, lease_until = 0, error = ?
    WHERE slug = ? AND lease_until = ?
  `).run(phase, publicationIsActive({ ...job, phase }) ? nextCheckAt : null, error, job.slug, job.leaseUntil)
}
