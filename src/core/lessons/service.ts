/**
 * Lezioni di una materia: titolo, appunti e file allegati di qualsiasi tipo.
 * I file sono copiati nella cartella dati; qui si gestiscono solo i loro dati descrittivi.
 */
import { randomUUID } from 'node:crypto'
import { z, ZodError } from 'zod'
import { fromZodError, notFound, UserFacingError } from '../errors'
import type { Id, Timestamp } from '../model'
import type { QuesitaRepository } from '../repository'

export interface LessonFile {
  id: Id
  lessonId: Id
  /** Nome originale del file, mostrato all'utente. */
  name: string
  /** Nome del file salvato nella cartella dati (generato dall'app). */
  storedName: string
  sizeBytes: number
  addedAt: Timestamp
}

export interface Lesson {
  id: Id
  subjectId: Id
  title: string
  notes: string
  position: number
  createdAt: Timestamp
  updatedAt: Timestamp
  files: LessonFile[]
}

export const lessonInput = z.object({
  subjectId: z.string().min(1).max(100),
  title: z.string().trim().min(1, 'Inserisci il titolo della lezione').max(200, 'Al massimo 200 caratteri'),
  notes: z.string().max(20_000, 'Al massimo 20.000 caratteri').default('')
})
export type LessonInput = z.input<typeof lessonInput>

/** Limiti per i file allegati. */
export const LESSON_FILE_MAX_BYTES = 1024 * 1024 * 1024
export const LESSON_FILES_PER_ADD = 50

/** Estensioni che, aperte, eseguirebbero un programma: si mostrano nella cartella invece di aprirle. */
export const RISKY_EXTENSIONS = [
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta', 'lnk', 'pif', 'reg', 'cpl', 'jar', 'appref-ms'
]
export const isRiskyFile = (name: string) => RISKY_EXTENSIONS.includes(name.split('.').pop()?.toLowerCase() ?? '')

export interface LessonStore {
  list(subjectId: Id): Lesson[]
  get(id: Id): Lesson | null
  insert(l: Omit<Lesson, 'files'>): void
  update(id: Id, patch: { title: string; notes: string; updatedAt: Timestamp }): void
  delete(id: Id): void
  nextPosition(subjectId: Id): number
  move(id: Id, direction: 'up' | 'down'): void
  addFile(f: LessonFile, updatedAt: Timestamp): void
  getFile(id: Id): LessonFile | null
  deleteFile(id: Id): void
  /** Id di tutte le lezioni (per eliminare le cartelle rimaste senza lezione). */
  allIds(): Id[]
  countBySubject(): Record<Id, number>
}

function parse<T>(schema: z.ZodType<T>, v: unknown): T {
  try {
    return schema.parse(v)
  } catch (e) {
    if (e instanceof ZodError) throw fromZodError(e)
    throw e
  }
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file'
  const clean = base.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim().slice(0, 150)
  return clean || 'file'
}

export function createLessonService(store: LessonStore, repo: QuesitaRepository, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ? opts.now() : new Date()).toISOString()
  const must = (id: unknown): Lesson => {
    const l = typeof id === 'string' ? store.get(id) : null
    if (!l) throw notFound('Lezione')
    return l
  }
  return {
    list(subjectId: unknown): Lesson[] {
      if (typeof subjectId !== 'string' || !repo.getSubject(subjectId)) throw notFound('Materia')
      return store.list(subjectId)
    },
    get: must,
    create(input: unknown): Lesson {
      const v = parse(lessonInput, input)
      if (!repo.getSubject(v.subjectId)) throw notFound('Materia')
      const t = now()
      const id = randomUUID()
      store.insert({ id, subjectId: v.subjectId, title: v.title, notes: v.notes, position: store.nextPosition(v.subjectId), createdAt: t, updatedAt: t })
      return must(id)
    },
    update(id: unknown, input: unknown): Lesson {
      const l = must(id)
      const v = parse(lessonInput, { ...(input as object), subjectId: l.subjectId })
      store.update(l.id, { title: v.title, notes: v.notes, updatedAt: now() })
      return must(l.id)
    },
    /** Restituisce i file da eliminare dal disco. */
    delete(id: unknown): LessonFile[] {
      const l = must(id)
      store.delete(l.id)
      return l.files
    },
    move(id: unknown, direction: unknown): void {
      const l = must(id)
      if (direction !== 'up' && direction !== 'down') throw new UserFacingError('Direzione non valida', 'validation')
      store.move(l.id, direction)
    },
    /** Registra un file già copiato nella cartella della lezione. */
    addFile(lessonId: Id, f: { name: string; storedName: string; sizeBytes: number }): LessonFile {
      const l = must(lessonId)
      const file: LessonFile = { id: randomUUID(), lessonId: l.id, name: f.name, storedName: f.storedName, sizeBytes: f.sizeBytes, addedAt: now() }
      store.addFile(file, file.addedAt)
      return file
    },
    getFile(id: unknown): LessonFile {
      const f = typeof id === 'string' ? store.getFile(id) : null
      if (!f) throw notFound('File')
      return f
    },
    deleteFile(id: unknown): LessonFile {
      const f = typeof id === 'string' ? store.getFile(id) : null
      if (!f) throw notFound('File')
      store.deleteFile(f.id)
      return f
    },
    allIds: () => store.allIds(),
    countBySubject: () => store.countBySubject()
  }
}

export type LessonService = ReturnType<typeof createLessonService>
