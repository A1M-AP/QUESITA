import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteLessonStore } from '../src/db/lessonStore'
import { createService } from '../src/core/service'
import { createLessonService, isRiskyFile, sanitizeFileName } from '../src/core/lessons/service'
import { UserFacingError } from '../src/core/errors'
import { seed, tempDir } from './helpers'

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function setup() {
  const t = tempDir()
  const { db } = openDatabase(join(t.dir, 'q.sqlite'))
  cleanups.push(() => {
    db.close()
    t.cleanup()
  })
  const repo = new SqliteRepository(db)
  const service = createService(repo)
  const ids = seed(service)
  const lessons = createLessonService(new SqliteLessonStore(db), repo)
  return { service, lessons, ids }
}

describe('lezioni', () => {
  it('crea, ordina, modifica ed elimina le lezioni di una materia', () => {
    const { lessons, ids } = setup()
    const a = lessons.create({ subjectId: ids.subject.id, title: 'Lezione 1' })
    const b = lessons.create({ subjectId: ids.subject.id, title: 'Lezione 2', notes: 'Appunti' })
    expect(lessons.list(ids.subject.id).map((l) => l.title)).toEqual(['Lezione 1', 'Lezione 2'])
    lessons.move(b.id, 'up')
    expect(lessons.list(ids.subject.id).map((l) => l.title)).toEqual(['Lezione 2', 'Lezione 1'])
    expect(lessons.update(a.id, { title: 'Introduzione', notes: 'x' }).title).toBe('Introduzione')
    expect(() => lessons.create({ subjectId: ids.subject.id, title: '  ' })).toThrow(UserFacingError)
    lessons.delete(a.id)
    expect(lessons.list(ids.subject.id)).toHaveLength(1)
  })

  it('registra i file e li elimina con la materia', () => {
    const { service, lessons, ids } = setup()
    const l = lessons.create({ subjectId: ids.subject.id, title: 'Lezione 1' })
    const f = lessons.addFile(l.id, { name: 'slide.pptx', storedName: 'abcd1234-slide.pptx', sizeBytes: 2048 })
    expect(lessons.get(l.id).files).toMatchObject([{ id: f.id, name: 'slide.pptx', sizeBytes: 2048 }])
    expect(service.subjectDeleteImpact(ids.subject.id).lessons).toBe(1)
    lessons.deleteFile(f.id)
    expect(lessons.get(l.id).files).toEqual([])
    lessons.addFile(l.id, { name: 'a.pdf', storedName: 'x-a.pdf', sizeBytes: 1 })
    service.deleteSubject(ids.subject.id)
    expect(lessons.allIds()).toEqual([])
  })

  it('pulisce i nomi dei file e riconosce quelli eseguibili', () => {
    expect(sanitizeFileName('..\\..\\evil:name?.pdf')).toBe('evil_name_.pdf')
    expect(sanitizeFileName('C:/x/y/Appunti lezione.docx')).toBe('Appunti lezione.docx')
    expect(isRiskyFile('setup.EXE')).toBe(true)
    expect(isRiskyFile('dispensa.pdf')).toBe(false)
  })
})
