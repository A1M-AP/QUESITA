import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { MIGRATIONS } from '../src/db/migrations'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteQuizStore } from '../src/db/quizStore'
import { createService } from '../src/core/service'
import { createQuizService } from '../src/core/quiz/service'
import { UserFacingError } from '../src/core/errors'
import { answersForExisting } from '../src/core/import/solutions'
import type { ImportCandidate } from '../src/core/import/types'
import { seed, tempDir } from './helpers'

const cleanups: Array<() => void> = []
afterEach(() => {
  // In ordine inverso: prima si chiude il database, poi si cancella la cartella (su Windows serve).
  for (const c of cleanups.splice(0).reverse()) c()
})

function open() {
  const t = tempDir()
  const opened = openDatabase(join(t.dir, 'q.sqlite'))
  cleanups.push(() => {
    opened.db.close()
    t.cleanup()
  })
  const repo = new SqliteRepository(opened.db)
  return { ...opened, repo, service: createService(repo), dir: t.dir }
}

const mcInput = (paniereId: string, text: string, correct: number | null) => ({
  paniereId,
  kind: 'multiple_choice' as const,
  text,
  originalAnswerText: '',
  notes: '',
  options: ['Uno', 'Due', 'Tre'].map((x, i) => ({ text: x, isOriginalCorrect: i === correct }))
})

describe('migrazione v7: panieri senza materia', () => {
  it('ricostruisce la tabella dei panieri senza perdere domande, opzioni né sessioni', () => {
    const t = tempDir()
    cleanups.push(t.cleanup)
    const file = join(t.dir, 'q.sqlite')
    // Database alla versione 6, con dati.
    const v6 = openDatabase(file, { migrations: MIGRATIONS.filter((m) => m.version <= 6) })
    const s6 = createService(new SqliteRepository(v6.db))
    const ids = (() => {
      const course = s6.createCourse({ name: 'Corso' })
      const subject = s6.createSubject({ courseId: course.id, name: 'Materia' })
      v6.db
        .prepare("INSERT INTO panieri (id, subject_id, name, description, created_at, updated_at) VALUES ('p1', ?, 'Vecchio', '', 'x', 'x')")
        .run(subject.id)
      return { course, subject }
    })()
    s6.createQuestion(mcInput('p1', 'Domanda vecchia', 1))
    v6.db.close()

    const v7 = openDatabase(file, { migrations: MIGRATIONS.filter((m) => m.version <= 7) })
    cleanups.push(() => v7.db.close())
    expect(v7.previousVersion).toBe(6)
    expect(v7.currentVersion).toBe(7)
    expect(v7.preMigrationBackup).not.toBeNull()
    const repo = new SqliteRepository(v7.db)
    const p = repo.getPaniere('p1')!
    expect(p.subjectId).toBe(ids.subject.id)
    expect(p.courseId).toBe(ids.course.id)
    const qs = repo.listQuestions({ search: '', paniereId: 'p1', limit: 10 })
    expect(qs).toHaveLength(1)
    expect(repo.getQuestion(qs[0]!.id)!.options).toHaveLength(3)
    expect(v7.db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })
    // I vincoli restano attivi: eliminare la materia elimina il suo paniere e le domande.
    repo.deleteSubject(ids.subject.id)
    expect(repo.getPaniere('p1')).toBeNull()
    expect(v7.db.prepare('SELECT COUNT(*) n FROM questions').get()).toEqual({ n: 0 })
  })
})

describe('panieri liberi e del corso', () => {
  it('crea un paniere senza corso né materia e lo usa per quiz e ricerche', () => {
    const { service, db } = open()
    const free = service.createPaniere({ name: 'Solo domande' })
    expect(free.courseId).toBeNull()
    expect(free.subjectId).toBeNull()
    service.createQuestion(mcInput(free.id, 'Quanto fa uno più uno?', 1))
    const list = service.listQuestions({})
    expect(list[0]!.subjectName).toBe('')
    expect(service.listAllPanieri().map((p) => p.name)).toContain('Solo domande')
    const quiz = createQuizService(new SqliteQuizStore(db), new SqliteRepository(db))
    expect(quiz.progress().byPaniere[0]!.subjectName).toBe('')
    expect(quiz.createSession({ kind: 'practice', paniereIds: [free.id], count: 5 }).items).toHaveLength(1)
  })

  it('un paniere in una materia prende il corso della materia; il corso mostra tutti i suoi panieri', () => {
    const { service } = open()
    const ids = seed(service)
    expect(ids.paniere.courseId).toBe(ids.course.id)
    const direct = service.createPaniere({ name: 'Nel corso', courseId: ids.course.id })
    expect(service.listCoursePanieri(ids.course.id).map((p) => p.id).sort()).toEqual([ids.paniere.id, direct.id].sort())
    // Spostare la materia in un altro corso sposta anche i suoi panieri.
    const other = service.createCourse({ name: 'Altro' })
    service.updateSubject(ids.subject.id, { courseId: other.id, name: ids.subject.name })
    expect(service.getPaniere(ids.paniere.id).courseId).toBe(other.id)
    // Eliminare il corso elimina i panieri del corso, non quelli liberi.
    const free = service.createPaniere({ name: 'Libero' })
    service.deleteCourse(ids.course.id)
    expect(() => service.getPaniere(direct.id)).toThrow(UserFacingError)
    expect(service.getPaniere(free.id).name).toBe('Libero')
  })

  it('rifiuta un corso o una materia inesistenti', () => {
    const { service } = open()
    expect(() => service.createPaniere({ name: 'X', courseId: 'nessuno' })).toThrow(UserFacingError)
    expect(() => service.createPaniere({ name: 'X', subjectId: 'nessuna' })).toThrow(UserFacingError)
  })
})

describe('agenda personale', () => {
  it('aggiunge, filtra per data, modifica ed elimina impegni', () => {
    const { service } = open()
    const a = service.createAgendaEvent({ title: 'Webinar di orientamento', kind: 'webinar', date: '2026-12-10', startTime: '15:00', endTime: '16:30', location: 'https://example.org/w' })
    service.createAgendaEvent({ title: 'Consegna tesina', kind: 'scadenza', date: '2026-12-20' })
    expect(service.listAgenda().map((e) => e.title)).toEqual(['Webinar di orientamento', 'Consegna tesina'])
    expect(service.listAgenda('2026-12-15', '2026-12-31').map((e) => e.title)).toEqual(['Consegna tesina'])
    const b = service.updateAgendaEvent(a.id, { title: 'Webinar spostato', kind: 'webinar', date: '2026-12-11' })
    expect(b.startTime).toBeNull()
    service.deleteAgendaEvent(a.id)
    expect(service.listAgenda()).toHaveLength(1)
  })

  it('controlla date e orari', () => {
    const { service } = open()
    expect(() => service.createAgendaEvent({ title: 'X', date: '2026-13-40' })).toThrow(UserFacingError)
    expect(() => service.createAgendaEvent({ title: 'X', date: '2026-12-01', startTime: '25:00' })).toThrow(UserFacingError)
    expect(() => service.createAgendaEvent({ title: 'X', date: '2026-12-01', startTime: '10:00', endTime: '09:00' })).toThrow(UserFacingError)
    expect(() => service.createAgendaEvent({ title: '', date: '2026-12-01' })).toThrow(UserFacingError)
  })

  it('eliminando la materia l’impegno resta, senza materia', () => {
    const { service } = open()
    const ids = seed(service)
    const e = service.createAgendaEvent({ title: 'Lezione', kind: 'lezione', date: '2026-12-01', subjectId: ids.subject.id })
    service.deleteSubject(ids.subject.id)
    expect(service.listAgenda().find((x) => x.id === e.id)!.subjectId).toBeNull()
  })
})

describe('ripasso con ripetizione spaziata', () => {
  it('ripropone subito le sbagliate e le giuste solo dopo l’intervallo', () => {
    const { service, db, repo } = open()
    const ids = seed(service)
    const q1 = service.createQuestion(mcInput(ids.paniere.id, 'Prima domanda', 0))
    const q2 = service.createQuestion(mcInput(ids.paniere.id, 'Seconda domanda', 0))
    const q3 = service.createQuestion(mcInput(ids.paniere.id, 'Terza domanda', 0))
    db.exec(`INSERT INTO quiz_sessions (id, kind, feedback, total, created_at) VALUES ('s', 'practice', 'immediate', 3, '2026-01-01')`)
    const answer = (id: string, qid: string, outcome: string, daysAgo: number) =>
      db
        .prepare(
          `INSERT INTO quiz_items (id, session_id, question_id, position, kind, question_text, outcome, answered_at)
           VALUES (?, 's', ?, 0, 'multiple_choice', 'x', ?, ?)`
        )
        .run(id, qid, outcome, new Date(Date.now() - daysAgo * 86_400_000).toISOString())
    answer('a1', q1.id, 'wrong', 0) // sbagliata oggi: da ripassare
    answer('a2', q2.id, 'correct', 0) // giusta oggi (1ª volta): tra 1 giorno
    answer('a3', q3.id, 'correct', 10) // giusta due volte, l'ultima 4 giorni fa: intervallo 3 giorni, scaduto
    answer('a4', q3.id, 'correct', 4)
    const quiz = createQuizService(new SqliteQuizStore(db), repo)
    const due = quiz.sourceCounts([ids.paniere.id]).due
    expect(due).toBe(2)
    const session = quiz.createSession({ kind: 'review', source: 'due', count: 10 })
    expect(session.items.map((i) => i.text).sort()).toEqual(['Prima domanda', 'Terza domanda'])
    expect(quiz.studyDays('2000-01-01').reduce((n, d) => n + d.correct + d.wrong, 0)).toBe(4)
  })
})

describe('soluzioni per domande già salvate', () => {
  const sol = (text: string, options: Array<[string, boolean]>): ImportCandidate => ({
    key: text,
    include: true,
    kind: 'multiple_choice',
    text,
    options: options.map(([t, c]) => ({ text: t, isOriginalCorrect: c })),
    originalAnswerText: '',
    notes: '',
    answerSource: 'marked',
    source: {},
    confidence: 1,
    issues: [],
    duplicate: null,
    edited: false
  })

  it('abbina per testo e indica le opzioni giuste; ignora opzioni diverse', () => {
    const text = 'Quale tra le seguenti è la capitale amministrativa della regione indicata nella traccia?'
    const other = 'Quale organo dello Stato esercita la funzione legislativa secondo la Costituzione italiana?'
    const r = answersForExisting(
      [
        { id: 'q1', kind: 'multiple_choice', text, options: [{ text: 'Roma' }, { text: 'Milano' }], notes: '' },
        { id: 'q2', kind: 'multiple_choice', text: other, options: [{ text: 'Il Parlamento' }, { text: 'Il Governo' }], notes: '' }
      ],
      [sol(text, [['Roma', false], ['Milano', true]]), sol(other, [['La Corte', true], ['Il Governo', false]])]
    )
    expect(r.answers).toEqual([{ id: 'q1', correctPositions: [1], answerText: '', notes: '' }])
  })
})
