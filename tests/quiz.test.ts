import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteQuizStore } from '../src/db/quizStore'
import { createService } from '../src/core/service'
import { createQuizService } from '../src/core/quiz/service'
import { UserFacingError } from '../src/core/errors'
import { quizScore } from '../src/core/quiz/types'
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
  // Generatore deterministico: l'ordine non viene mescolato.
  const quiz = createQuizService(new SqliteQuizStore(db), repo, { random: () => 0.999999 })
  const mc = (text: string, correct: number | null) =>
    service.createQuestion({
      paniereId: ids.paniere.id,
      kind: 'multiple_choice',
      text,
      originalAnswerText: '',
      notes: '',
      options: ['Milano', 'Roma', 'Napoli'].map((x, i) => ({ text: x, isOriginalCorrect: i === correct }))
    })
  const open = (text: string, answer: string) =>
    service.createQuestion({ paniereId: ids.paniere.id, kind: 'open', text, originalAnswerText: answer, notes: '', options: [] })
  return { db, service, quiz, ids, mc, open }
}

describe('quiz', () => {
  it('usa solo domande con risposta indicata e corregge la scelta multipla', () => {
    const s = setup()
    s.mc('Capitale?', 1)
    s.mc('Senza risposta?', null)
    s.open('Definisci X', 'X è Y')
    const v = s.quiz.createSession({ count: 10 })
    expect(v.session.total).toBe(2)
    const mcItem = v.items.find((i) => i.kind === 'multiple_choice')!
    // Prima della risposta la soluzione non è visibile.
    expect(mcItem.expected).toBeNull()
    const roma = mcItem.options.find((o) => o.text === 'Roma')!.letter
    const after = s.quiz.answer(v.session.id, mcItem.id, { type: 'choice', selected: [roma] })
    const answered = after.items.find((i) => i.id === mcItem.id)!
    expect(answered).toMatchObject({ outcome: 'correct', expected: [roma] })
    expect(() => s.quiz.answer(v.session.id, mcItem.id, { type: 'choice', selected: [roma] })).toThrow(UserFacingError)

    const openItem = after.items.find((i) => i.kind === 'open')!
    expect(openItem.referenceAnswer).toBe('X è Y')
    s.quiz.answer(v.session.id, openItem.id, { type: 'open', text: 'boh', selfAssessment: 'wrong' })
    const done = s.quiz.finish(v.session.id)
    expect(done.session).toMatchObject({ answered: 2, correct: 1, wrong: 1, skipped: 0 })
    expect(done.session.finishedAt).not.toBeNull()
  })

  it('in modalità esame mostra la correzione solo alla fine e segna come saltate le domande lasciate', () => {
    const s = setup()
    s.mc('Uno?', 0)
    s.mc('Due?', 1)
    const v = s.quiz.createSession({ kind: 'exam', kinds: ['multiple_choice'] })
    expect(v.session.feedback).toBe('end')
    const first = v.items[0]!
    const wrongLetter = first.options.find((o) => o.text !== (first.text === 'Uno?' ? 'Milano' : 'Roma'))!.letter
    const mid = s.quiz.answer(v.session.id, first.id, { type: 'choice', selected: [wrongLetter] })
    expect(mid.items[0]).toMatchObject({ answered: true, outcome: null, expected: null })
    expect(mid.session.wrong).toBe(0)
    const end = s.quiz.finish(v.session.id)
    expect(end.items.map((i) => i.outcome)).toEqual(['wrong', 'skipped'])
    expect(end.items[0]!.expected).not.toBeNull()
  })

  it('il ripasso propone le domande sbagliate l’ultima volta e quelle mai affrontate', () => {
    const s = setup()
    const right = new Map([s.mc('A?', 0), s.mc('B?', 1), s.mc('C?', 2)].map((q, i) => [q.id, ['Milano', 'Roma', 'Napoli'][i]!]))
    // Le 2 domande della sessione sono scelte a caso: la prima risposta è sbagliata, la seconda giusta.
    const v = s.quiz.createSession({ count: 2 })
    const b = { id: v.items[0]!.questionId! }
    v.items.forEach((item, i) => {
      const correct = right.get(item.questionId!)!
      const pick = i === 0 ? ['Milano', 'Roma', 'Napoli'].find((t) => t !== correct)! : correct
      s.quiz.answer(v.session.id, item.id, { type: 'choice', selected: [item.options.find((o) => o.text === pick)!.letter] })
    })
    s.quiz.finish(v.session.id)
    const counts = s.quiz.sourceCounts()
    expect(counts).toEqual({ all: 3, due: 1, wrong: 1, review: 0, unseen: 1, marked: 0 })
    const r = s.quiz.createSession({ kind: 'review', source: 'wrong' })
    expect(r.items.map((i) => i.questionId)).toEqual([b.id])
    const p = s.quiz.progress()
    expect(p).toMatchObject({ eligible: 3, seen: 2, lastCorrect: 1, lastWrong: 1, sessions: 2, answeredTotal: 2 })
    expect(p.byPaniere).toHaveLength(1)
  })

  it('i risultati restano anche se la domanda viene modificata o eliminata', () => {
    const s = setup()
    const q = s.mc('Capitale?', 1)
    const v = s.quiz.createSession({})
    s.quiz.answer(v.session.id, v.items[0]!.id, { type: 'skip' })
    s.service.deleteQuestion(q.id)
    const after = s.quiz.getSession(v.session.id)
    expect(after.items[0]).toMatchObject({ text: 'Capitale?', questionId: null, outcome: 'skipped' })
    expect(() => s.quiz.createSession({})).toThrow(/Nessuna domanda/)
    expect(s.quiz.deleteHistory()).toBe(1)
    expect(s.quiz.listSessions()).toEqual([])
  })
})

describe('lettura, preferite e azzeramento', () => {
  it('mostra le risposte esatte, filtra per parola chiave e preferite', () => {
    const s = setup()
    const a = s.mc('Qual è la capitale d’Italia?', 1)
    s.mc('Fiume più lungo?', 0)
    s.open('Definisci il diritto', 'Insieme di norme')
    const all = s.quiz.study({})
    expect(all.items).toHaveLength(3)
    const cap = all.items.find((i) => i.questionId === a.id)!
    expect(cap.options.filter((o) => o.correct).map((o) => o.text)).toEqual(['Roma'])
    expect(s.quiz.study({ keyword: 'CAPITALE italia' }).items.map((i) => i.questionId)).toEqual([a.id])
    expect(s.quiz.study({ keyword: '100%' }).items).toHaveLength(0)
    s.quiz.setMarked(a.id, true)
    s.quiz.setMarked(a.id, true)
    expect(s.quiz.sourceCounts([], '').marked).toBe(1)
    const v = s.quiz.createSession({ source: 'marked' })
    expect(v.items.map((i) => i.questionId)).toEqual([a.id])
    s.quiz.setMarked(a.id, false)
    expect(s.quiz.study({ source: 'marked' }).items).toHaveLength(0)
  })

  it('azzera affrontate e sbagliate senza cancellare lo storico', () => {
    let t = Date.parse('2026-12-03T10:00:00Z')
    const s = setup()
    const quiz = createQuizService(new SqliteQuizStore(s.db), new SqliteRepository(s.db), { now: () => new Date((t += 1000)), random: () => 0.999999 })
    const q = s.mc('A?', 0)
    const v = quiz.createSession({})
    const wrong = v.items[0]!.options.find((o) => o.text !== 'Milano')!.letter
    quiz.answer(v.session.id, v.items[0]!.id, { type: 'choice', selected: [wrong] })
    quiz.finish(v.session.id)
    quiz.setMarked(q.id, true)
    expect(quiz.sourceCounts()).toMatchObject({ wrong: 1, unseen: 0, marked: 1 })
    expect(quiz.resetProgress({ paniereIds: [s.ids.paniere.id] })).toBe(1)
    expect(quiz.sourceCounts()).toMatchObject({ wrong: 0, unseen: 1, marked: 1 })
    quiz.resetProgress({ progress: false, marks: true })
    expect(quiz.sourceCounts().marked).toBe(0)
    expect(quiz.listSessions()).toHaveLength(1)
    expect(() => quiz.resetProgress({ progress: false })).toThrow(UserFacingError)
  })

  it('applica il limite di tempo e calcola il punteggio', () => {
    let t = Date.parse('2026-12-03T10:00:00Z')
    const s = setup()
    const quiz = createQuizService(new SqliteQuizStore(s.db), new SqliteRepository(s.db), { now: () => new Date(t), random: () => 0.999999 })
    s.mc('Uno?', 0)
    s.mc('Due?', 1)
    const v = quiz.createSession({ kind: 'exam', timeLimitMinutes: 1, scoring: { correct: 1, wrong: -0.25, blank: 0 } })
    expect(v.session).toMatchObject({ timeLimitMinutes: 1, scoring: { correct: 1, wrong: -0.25, blank: 0 } })
    const first = v.items[0]!
    const right = first.options.find((o) => o.text === (first.text === 'Uno?' ? 'Milano' : 'Roma'))!.letter
    quiz.answer(v.session.id, first.id, { type: 'choice', selected: [right] })
    t += 5 * 60_000
    expect(() => quiz.answer(v.session.id, v.items[1]!.id, { type: 'skip' })).toThrow(/tempo/)
    const end = quiz.finish(v.session.id)
    expect(quizScore(end.session)).toBe(1)
  })
})
