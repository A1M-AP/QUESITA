import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { createService } from '../src/core/service'

export function tempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'quesita-test-'))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

export function openService(file: string) {
  const opened = openDatabase(file)
  return { ...opened, service: createService(new SqliteRepository(opened.db)) }
}

/** Crea corso › materia › paniere e restituisce gli id. */
export function seed(service: ReturnType<typeof openService>['service']) {
  const course = service.createCourse({ name: 'Giurisprudenza' })
  const subject = service.createSubject({ courseId: course.id, name: 'Diritto privato' })
  const paniere = service.createPaniere({ subjectId: subject.id, name: 'Paniere 2026' })
  return { course, subject, paniere }
}
