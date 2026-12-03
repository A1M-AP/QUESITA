import type { Id, Timestamp } from '../core/model'
import type { Lesson, LessonFile, LessonStore } from '../core/lessons/service'
import { transaction, type Db } from './database'

type Row = Record<string, unknown>

const toFile = (r: Row): LessonFile => ({
  id: r.id as string,
  lessonId: r.lesson_id as string,
  name: r.name as string,
  storedName: r.stored_name as string,
  sizeBytes: Number(r.size_bytes),
  addedAt: r.added_at as string
})

const byName = new Intl.Collator('it', { numeric: true, sensitivity: 'base' })

export class SqliteLessonStore implements LessonStore {
  constructor(private readonly db: Db) {}

  private filesOf(ids: Id[]): Map<Id, LessonFile[]> {
    const map = new Map<Id, LessonFile[]>()
    if (ids.length === 0) return map
    const rows = this.db
      .prepare(`SELECT * FROM lesson_files WHERE lesson_id IN (${ids.map(() => '?').join(', ')}) ORDER BY added_at, name`)
      .all(...ids) as Row[]
    for (const r of rows) {
      const f = toFile(r)
      map.set(f.lessonId, [...(map.get(f.lessonId) ?? []), f])
    }
    // Ordine alfabetico, con i numeri in ordine naturale ("Lezione 2" prima di "Lezione 10").
    for (const list of map.values()) list.sort((a, b) => byName.compare(a.name, b.name))
    return map
  }

  private toLessons(rows: Row[]): Lesson[] {
    const files = this.filesOf(rows.map((r) => r.id as string))
    return rows.map((r) => ({
      id: r.id as string,
      subjectId: r.subject_id as string,
      title: r.title as string,
      notes: r.notes as string,
      position: Number(r.position),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string,
      files: files.get(r.id as string) ?? []
    }))
  }

  list(subjectId: Id): Lesson[] {
    return this.toLessons(this.db.prepare('SELECT * FROM lessons WHERE subject_id = ? ORDER BY position, created_at').all(subjectId) as Row[])
  }

  get(id: Id): Lesson | null {
    return this.toLessons(this.db.prepare('SELECT * FROM lessons WHERE id = ?').all(id) as Row[])[0] ?? null
  }

  insert(l: Omit<Lesson, 'files'>): void {
    this.db
      .prepare('INSERT INTO lessons (id, subject_id, title, notes, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(l.id, l.subjectId, l.title, l.notes, l.position, l.createdAt, l.updatedAt)
  }

  update(id: Id, p: { title: string; notes: string; updatedAt: Timestamp }): void {
    this.db.prepare('UPDATE lessons SET title = ?, notes = ?, updated_at = ? WHERE id = ?').run(p.title, p.notes, p.updatedAt, id)
  }

  delete(id: Id): void {
    this.db.prepare('DELETE FROM lessons WHERE id = ?').run(id)
  }

  nextPosition(subjectId: Id): number {
    const r = this.db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM lessons WHERE subject_id = ?').get(subjectId) as Row
    return Number(r.n)
  }

  move(id: Id, direction: 'up' | 'down'): void {
    transaction(this.db, () => {
      const l = this.db.prepare('SELECT subject_id FROM lessons WHERE id = ?').get(id) as Row | undefined
      if (!l) return
      const ids = (this.db.prepare('SELECT id FROM lessons WHERE subject_id = ? ORDER BY position, created_at').all(l.subject_id as string) as Row[]).map(
        (r) => r.id as string
      )
      const i = ids.indexOf(id)
      const j = direction === 'up' ? i - 1 : i + 1
      if (i < 0 || j < 0 || j >= ids.length) return
      ;[ids[i], ids[j]] = [ids[j]!, ids[i]!]
      const upd = this.db.prepare('UPDATE lessons SET position = ? WHERE id = ?')
      ids.forEach((x, n) => upd.run(n, x))
    })
  }

  addFile(f: LessonFile, updatedAt: Timestamp): void {
    transaction(this.db, () => {
      this.db
        .prepare('INSERT INTO lesson_files (id, lesson_id, name, stored_name, size_bytes, added_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(f.id, f.lessonId, f.name, f.storedName, f.sizeBytes, f.addedAt)
      this.db.prepare('UPDATE lessons SET updated_at = ? WHERE id = ?').run(updatedAt, f.lessonId)
    })
  }

  getFile(id: Id): LessonFile | null {
    const r = this.db.prepare('SELECT * FROM lesson_files WHERE id = ?').get(id) as Row | undefined
    return r ? toFile(r) : null
  }

  deleteFile(id: Id): void {
    this.db.prepare('DELETE FROM lesson_files WHERE id = ?').run(id)
  }

  allIds(): Id[] {
    return (this.db.prepare('SELECT id FROM lessons').all() as Row[]).map((r) => r.id as string)
  }

  countBySubject(): Record<Id, number> {
    const out: Record<Id, number> = {}
    for (const r of this.db.prepare('SELECT subject_id, COUNT(*) AS n FROM lessons GROUP BY subject_id').all() as Row[]) {
      out[r.subject_id as string] = Number(r.n)
    }
    return out
  }
}
