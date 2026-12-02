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
  QUIZ_KIND_LABEL,
  QUIZ_SOURCE_LABEL,
  quizAnswerInput,
  type QuizItemView,
  type QuizKind,
  type QuizOutcome,
  type QuizProgress,
  type QuizSession,
  type QuizSource,
  type QuizView
} from './types'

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
  eligibleQuestionIds(f: { paniereIds: Id[]; kinds: QuestionKind[]; source: QuizSource }): Id[]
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
}

export interface QuizOptions {
  now?: () => Date
  /** Numero casuale in [0, 1): sostituibile nei test. */
  random?: () => number
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j]!, a[i]!]
  }
  return a
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()

export function createQuizService(store: QuizStore, repo: QuesitaRepository, opts: QuizOptions = {}) {
  const now = () => (opts.now ? opts.now() : new Date()).toISOString()
  const random = opts.random ?? Math.random

  function view(sessionId: unknown): QuizView {
    const s = typeof sessionId === 'string' ? store.getSession(sessionId) : null
    if (!s) throw notFound('Sessione')
    const items = store.listItems(s.id)
    const states = store.questionStates(items.map((i) => i.questionId).filter((x): x is Id => !!x))
    const finished = s.finishedAt !== null
    const views: QuizItemView[] = items.map((i) => {
      const answered = i.outcome !== null
      // La soluzione si mostra solo quando può aiutare: dopo la risposta (correzione immediata o domande aperte) o a fine sessione.
      const reveal = finished || (answered && (s.feedback === 'immediate' || i.kind === 'open'))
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
        verificationState: i.questionId ? (states.get(i.questionId) ?? null) : null
      }
    })
    const summary = store.listSessions(1000).find((x) => x.id === s.id)!
    return { session: finished || s.feedback === 'immediate' ? summary : { ...summary, correct: 0, wrong: 0 }, items: views }
  }

  return {
    /** Crea una sessione pescando a caso tra le domande con risposta indicata. */
    createSession(input: unknown): QuizView {
      const q = newQuizInput.parse(input)
      for (const id of q.paniereIds) if (!repo.getPaniere(id)) throw notFound('Paniere')
      const ids = store.eligibleQuestionIds({ paniereIds: q.paniereIds, kinds: q.kinds, source: q.source })
      if (ids.length === 0) {
        throw new UserFacingError(
          q.source === 'all'
            ? 'Nessuna domanda utilizzabile: servono domande con la risposta indicata.'
            : `Nessuna domanda per “${QUIZ_SOURCE_LABEL[q.source]}” con questi filtri.`,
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
          feedback: q.kind === 'exam' ? 'end' : q.feedback,
          title: `${QUIZ_KIND_LABEL[q.kind]} · ${QUIZ_SOURCE_LABEL[q.source]}`,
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
      const a = quizAnswerInput.parse(input)
      const at = now()
      if (a.type === 'skip') {
        store.saveAnswer(item.id, { selected: null, openAnswer: null, outcome: 'skipped', answeredAt: at })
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

    /** Conteggi per avviare velocemente un ripasso, con gli stessi filtri del quiz. */
    sourceCounts(paniereIds: unknown = []): Record<QuizSource, number> {
      const ids = Array.isArray(paniereIds) ? paniereIds.filter((x): x is string => typeof x === 'string') : []
      const kinds: QuestionKind[] = ['multiple_choice', 'open']
      return {
        all: store.eligibleQuestionIds({ paniereIds: ids, kinds, source: 'all' }).length,
        wrong: store.eligibleQuestionIds({ paniereIds: ids, kinds, source: 'wrong' }).length,
        review: store.eligibleQuestionIds({ paniereIds: ids, kinds, source: 'review' }).length,
        unseen: store.eligibleQuestionIds({ paniereIds: ids, kinds, source: 'unseen' }).length
      }
    }
  }
}

export type QuizService = ReturnType<typeof createQuizService>
