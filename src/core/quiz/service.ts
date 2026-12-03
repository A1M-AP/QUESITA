/**
 * Casi d'uso del quiz: creazione della sessione, correzione, risultati e progressi.
 */
import { randomUUID } from 'node:crypto'
import { notFound, UserFacingError } from '../errors'
import { optionLetter, type Id, type QuestionKind } from '../model'
import type { QuesitaRepository } from '../repository'
import type { VerificationState } from '../verification/types'
import {
  newQuizInput,
  questionFilter,
  QUIZ_KIND_LABEL,
  QUIZ_SOURCE_LABEL,
  quizAnswerInput,
  type QuizItemView,
  type QuizKind,
  type QuizOutcome,
  type QuizProgress,
  type QuizSession,
  type QuizSource,
  type QuizView,
  type StudyDay,
  type StudyItem
} from './types'
import { z } from 'zod'

export interface QuizItemRecord {
  id: Id
  sessionId: Id
  questionId: Id | null
  paniereId: Id | null
  position: number
  kind: QuestionKind
  questionText: string
  options: Array<{ letter: string; text: string }>
  expected: string[]
  referenceAnswer: string
  selected: string[] | null
  openAnswer: string | null
  outcome: QuizOutcome | null
  answeredAt: string | null
}

export interface QuizSessionRecord {
  id: Id
  kind: QuizKind
  feedback: 'immediate' | 'end'
  title: string
  settings: unknown
  total: number
  createdAt: string
  finishedAt: string | null
}

/** Persistenza del quiz (adattatore SQLite in src/db/quizStore.ts). */
export interface QuizStore {
  /** Domande con risposta indicata che rispettano i filtri, in ordine stabile. */
  eligibleQuestionIds(f: { paniereIds: Id[]; kinds: QuestionKind[]; source: QuizSource; keyword?: string }): Id[]
  studyRows(
    f: { paniereIds: Id[]; kinds: QuestionKind[]; source: QuizSource; keyword?: string },
    limit: number
  ): Array<{ id: Id; paniereName: string; marked: boolean; lastOutcome: 'correct' | 'wrong' | null }>
  setMarked(questionId: Id, marked: boolean, at: string): void
  markedAmong(ids: Id[]): Set<Id>
  /** Note personali dell'utente sulle domande indicate. */
  notesAmong?(ids: Id[]): Map<Id, string>
  resetProgress(paniereIds: Id[], what: { progress: boolean; marks: boolean }, at: string): number
  insertSession(s: QuizSessionRecord, items: QuizItemRecord[]): void
  getSession(id: Id): QuizSessionRecord | null
  listItems(sessionId: Id): QuizItemRecord[]
  saveAnswer(itemId: Id, a: { selected: string[] | null; openAnswer: string | null; outcome: QuizOutcome; answeredAt: string }): void
  finish(sessionId: Id, at: string): void
  listSessions(limit: number): QuizSession[]
  deleteSession(id: Id): boolean
  deleteAll(): number
  questionStates(ids: Id[]): Map<Id, VerificationState>
  progress(): QuizProgress
  /** Risposte date per giorno (data locale), dal giorno indicato in poi. */
  studyDays(fromDay: string): StudyDay[]
}

export interface QuizOptions {
  now?: () => Date
  /** Numero casuale in [0, 1): sostituibile nei test. */
  random?: () => number
}

const sessionFlashcards = (settings: unknown) =>
  typeof settings === 'object' && settings !== null && (settings as { flashcards?: unknown }).flashcards === true

function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

/** Massimo di domande mostrate insieme in lettura. */
export const STUDY_LIMIT = 3000

const resetInput = z.object({
  paniereIds: z.array(z.string().min(1)).max(500).default([]),
  progress: z.boolean().default(true),
  marks: z.boolean().default(false)
})

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()

export function createQuizService(store: QuizStore, repo: QuesitaRepository, opts: QuizOptions = {}) {
  const now = () => (opts.now ? opts.now() : new Date()).toISOString()
  const random = opts.random ?? Math.random

  function view(sessionId: unknown): QuizView {
    const s = typeof sessionId === 'string' ? store.getSession(sessionId) : null
    if (!s) throw notFound('Sessione')
    const items = store.listItems(s.id)
    const qids = items.map((i) => i.questionId).filter((x): x is Id => !!x)
    const states = store.questionStates(qids)
    const marks = store.markedAmong(qids)
    const notes = store.notesAmong?.(qids) ?? new Map<Id, string>()
    const finished = s.finishedAt !== null
    const views: QuizItemView[] = items.map((i) => {
      const answered = i.outcome !== null
      // La soluzione si mostra solo quando può aiutare: dopo la risposta (correzione immediata o domande aperte) o a fine sessione.
      const flash = sessionFlashcards(s.settings)
      // Flashcard: la risposta è sul retro della carta, quindi è disponibile subito.
      const reveal = finished || flash || (answered && (s.feedback === 'immediate' || i.kind === 'open'))
      return {
        id: i.id,
        position: i.position,
        questionId: i.questionId,
        kind: i.kind,
        text: i.questionText,
        options: i.options,
        answered,
        outcome: reveal ? i.outcome : answered && i.outcome === 'skipped' ? 'skipped' : null,
        selected: i.selected ?? [],
        openAnswer: i.openAnswer ?? '',
        expected: reveal ? i.expected : null,
        referenceAnswer: reveal || i.kind === 'open' ? i.referenceAnswer : null,
        verificationState: i.questionId ? (states.get(i.questionId) ?? null) : null,
        marked: i.questionId ? marks.has(i.questionId) : false,
        // In simulazione la nota personale resta nascosta fino alla fine (nessun aiuto).
        note: i.questionId && (s.kind !== 'exam' || finished) ? (notes.get(i.questionId) ?? '') : ''
      }
    })
    const summary = store.listSessions(1000).find((x) => x.id === s.id)!
    return { session: finished || s.feedback === 'immediate' ? summary : { ...summary, correct: 0, wrong: 0 }, items: views }
  }

  return {
    /** Crea una sessione pescando a caso tra le domande con risposta indicata. */
    createSession(input: unknown): QuizView {
      const parsed = newQuizInput.parse(input)
      // Le flashcard sono un ripasso con autovalutazione: mai una simulazione d'esame.
      const q = parsed.flashcards && parsed.kind === 'exam' ? { ...parsed, kind: 'review' as const } : parsed
      for (const id of q.paniereIds) if (!repo.getPaniere(id)) throw notFound('Paniere')
      const ids = store.eligibleQuestionIds({ paniereIds: q.paniereIds, kinds: q.kinds, source: q.source, keyword: q.keyword })
      if (ids.length === 0) {
        throw new UserFacingError(
          q.source === 'all' && !q.keyword
            ? 'Nessuna domanda utilizzabile: servono domande con la risposta indicata.'
            : `Nessuna domanda per “${QUIZ_SOURCE_LABEL[q.source]}”${q.keyword ? ` con “${q.keyword}”` : ''} con questi filtri.`,
          'validation'
        )
      }
      const picked = shuffle(ids, random).slice(0, q.count)
      const sessionId = randomUUID()
      const items: QuizItemRecord[] = []
      for (const [position, qid] of picked.entries()) {
        const question = repo.getQuestion(qid)
        if (!question) continue
        // Le opzioni si mescolano: la lettera mostrata segue il nuovo ordine.
        const order = question.kind === 'multiple_choice' ? shuffle(question.options, random) : []
        const options = order.map((o, i) => ({ letter: optionLetter(i), text: o.text }))
        items.push({
          id: randomUUID(),
          sessionId,
          questionId: question.id,
          paniereId: question.paniereId,
          position,
          kind: question.kind,
          questionText: question.text,
          options,
          expected: order.flatMap((o, i) => (o.isOriginalCorrect ? [optionLetter(i)] : [])),
          referenceAnswer: question.kind === 'open' ? question.originalAnswerText : '',
          selected: null,
          openAnswer: null,
          outcome: null,
          answeredAt: null
        })
      }
      store.insertSession(
        {
          id: sessionId,
          kind: q.kind,
          feedback: q.kind === 'exam' ? 'end' : q.flashcards ? 'immediate' : q.feedback,
          title: `${q.flashcards ? 'Flashcard' : QUIZ_KIND_LABEL[q.kind]} · ${QUIZ_SOURCE_LABEL[q.source]}${q.keyword ? ` · “${q.keyword}”` : ''}`,
          settings: q,
          total: items.length,
          createdAt: now(),
          finishedAt: null
        },
        items
      )
      return view(sessionId)
    },

    getSession: view,

    answer(sessionId: unknown, itemId: unknown, input: unknown): QuizView {
      const v = view(sessionId)
      if (v.session.finishedAt) throw new UserFacingError('La sessione è già conclusa.', 'conflict')
      const item = typeof itemId === 'string' ? store.listItems(v.session.id).find((i) => i.id === itemId) : undefined
      if (!item) throw notFound('Domanda del quiz')
      if (item.outcome !== null) throw new UserFacingError('Hai già risposto a questa domanda.', 'conflict')
      if (v.session.timeLimitMinutes > 0) {
        // Margine di 30 secondi per il ritardo tra interfaccia e salvataggio.
        const deadline = Date.parse(v.session.createdAt) + v.session.timeLimitMinutes * 60_000 + 30_000
        if (Date.parse(now()) > deadline) throw new UserFacingError('Il tempo è scaduto: concludi la simulazione per vedere i risultati.', 'conflict')
      }
      const a = quizAnswerInput.parse(input)
      const at = now()
      if (a.type === 'skip') {
        store.saveAnswer(item.id, { selected: null, openAnswer: null, outcome: 'skipped', answeredAt: at })
      } else if (v.session.flashcards && a.type === 'open') {
        // Flashcard: "la so" o "non la so" dopo aver girato la carta, anche per le domande a scelta multipla.
        store.saveAnswer(item.id, { selected: null, openAnswer: item.kind === 'open' ? (a.text ?? '') : null, outcome: a.selfAssessment, answeredAt: at })
      } else if (item.kind === 'multiple_choice') {
        if (a.type !== 'choice') throw new UserFacingError('Scegli una o più opzioni.', 'validation')
        const valid = new Set(item.options.map((o) => o.letter))
        const selected = [...new Set(a.selected)].filter((l) => valid.has(l))
        if (selected.length === 0) throw new UserFacingError('Scegli almeno un’opzione oppure salta la domanda.', 'validation')
        store.saveAnswer(item.id, { selected, openAnswer: null, outcome: sameSet(selected, item.expected) ? 'correct' : 'wrong', answeredAt: at })
      } else {
        if (a.type !== 'open') throw new UserFacingError('Indica se la tua risposta era corretta.', 'validation')
        store.saveAnswer(item.id, { selected: null, openAnswer: a.text ?? '', outcome: a.selfAssessment, answeredAt: at })
      }
      return view(v.session.id)
    },

    /** Conclude la sessione: le domande senza risposta risultano saltate. */
    finish(sessionId: unknown): QuizView {
      const v = view(sessionId)
      if (!v.session.finishedAt) {
        const at = now()
        for (const i of store.listItems(v.session.id)) {
          if (i.outcome === null) store.saveAnswer(i.id, { selected: null, openAnswer: null, outcome: 'skipped', answeredAt: at })
        }
        store.finish(v.session.id, at)
      }
      return view(v.session.id)
    },

    listSessions: (limit = 50) => store.listSessions(Math.min(Math.max(1, Number(limit) || 50), 500)),

    deleteSession(id: unknown): void {
      if (typeof id !== 'string' || !store.deleteSession(id)) throw notFound('Sessione')
    },

    deleteHistory: () => store.deleteAll(),

    progress: () => store.progress(),
    studyDays: (fromDay: unknown) =>
      store.studyDays(typeof fromDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fromDay) ? fromDay : '0000-01-01'),

    /** Conteggi per avviare velocemente un ripasso, con gli stessi filtri del quiz. */
    sourceCounts(paniereIds: unknown = [], keyword: unknown = ''): Record<QuizSource, number> {
      const ids = Array.isArray(paniereIds) ? paniereIds.filter((x): x is string => typeof x === 'string') : []
      const kw = typeof keyword === 'string' ? keyword.slice(0, 200) : ''
      const kinds: QuestionKind[] = ['multiple_choice', 'open']
      const n = (source: QuizSource) => store.eligibleQuestionIds({ paniereIds: ids, kinds, source, keyword: kw }).length
      return { all: n('all'), due: n('due'), wrong: n('wrong'), unseen: n('unseen'), marked: n('marked'), review: n('review') }
    },

    /** Modalità lettura: domande con la risposta esatta della fonte, senza creare una sessione. */
    study(input: unknown): { items: StudyItem[]; total: number; truncated: boolean } {
      const f = questionFilter.parse(input)
      const rows = store.studyRows(f, STUDY_LIMIT + 1)
      const states = store.questionStates(rows.slice(0, STUDY_LIMIT).map((r) => r.id))
    const notes = store.notesAmong?.(rows.slice(0, STUDY_LIMIT).map((r) => r.id)) ?? new Map<Id, string>()
      const items: StudyItem[] = []
      for (const r of rows.slice(0, STUDY_LIMIT)) {
        const q = repo.getQuestion(r.id)
        if (!q) continue
        items.push({
          questionId: q.id,
          paniereId: q.paniereId,
          paniereName: r.paniereName,
          kind: q.kind,
          text: q.text,
          options: q.options.map((o, i) => ({ letter: optionLetter(i), text: o.text, correct: o.isOriginalCorrect })),
          referenceAnswer: q.kind === 'open' ? q.originalAnswerText : '',
          marked: r.marked,
          lastOutcome: r.lastOutcome,
          verificationState: states.get(q.id) ?? 'none',
          note: notes.get(q.id) ?? ''
        })
      }
      return { items, total: items.length, truncated: rows.length > STUDY_LIMIT }
    },

    /** Aggiunge o toglie una domanda dalle preferite. */
    setMarked(questionId: unknown, marked: unknown): void {
      if (typeof questionId !== 'string' || !repo.getQuestion(questionId)) throw notFound('Domanda')
      store.setMarked(questionId, marked === true, now())
    },

    /** Azzera "affrontate" e "sbagliate" (e se richiesto le preferite); lo storico delle sessioni resta. */
    resetProgress(input: unknown): number {
      const r = resetInput.parse(input)
      if (!r.progress && !r.marks) throw new UserFacingError('Scegli cosa azzerare.', 'validation')
      for (const id of r.paniereIds) if (!repo.getPaniere(id)) throw notFound('Paniere')
      return store.resetProgress(r.paniereIds, { progress: r.progress, marks: r.marks }, now())
    }
  }
}

export type QuizService = ReturnType<typeof createQuizService>
