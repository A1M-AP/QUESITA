/**
 * Quiz e ripasso. La correzione usa la risposta originale della fonte (quella importata o inserita),
 * mai un esito AI: le domande senza risposta indicata non entrano nei quiz.
 */
import { z } from 'zod'
import type { Id, QuestionKind, Timestamp } from '../model'
import type { VerificationState } from '../verification/types'

export const QUIZ_KINDS = ['practice', 'review', 'exam'] as const
export type QuizKind = (typeof QUIZ_KINDS)[number]
export const QUIZ_KIND_LABEL: Record<QuizKind, string> = {
  practice: 'Esercitazione',
  review: 'Ripasso',
  exam: 'Simulazione d’esame'
}

/** Da quali domande pescare. */
export const QUIZ_SOURCES = ['all', 'due', 'wrong', 'unseen', 'marked', 'review'] as const
export type QuizSource = (typeof QUIZ_SOURCES)[number]
export const QUIZ_SOURCE_LABEL: Record<QuizSource, string> = {
  all: 'Tutte le domande con risposta',
  due: 'Da ripassare oggi (ripetizione spaziata)',
  wrong: 'Sbagliate l’ultima volta',
  review: 'Segnalate “da rivedere” dalla verifica',
  unseen: 'Mai affrontate',
  marked: 'Preferite'
}

/** Punteggio della simulazione: punti per risposta giusta, sbagliata e non data (anche negativi). */
export const quizScoring = z.object({
  correct: z.number().min(-100).max(100).default(1),
  wrong: z.number().min(-100).max(100).default(0),
  blank: z.number().min(-100).max(100).default(0)
})
export type QuizScoring = z.infer<typeof quizScoring>

export const QUIZ_OUTCOMES = ['correct', 'wrong', 'skipped'] as const
export type QuizOutcome = (typeof QUIZ_OUTCOMES)[number]

export const newQuizInput = z.object({
  kind: z.enum(QUIZ_KINDS).default('practice'),
  /** Vuoto = tutti i panieri. */
  paniereIds: z.array(z.string().min(1)).max(500).default([]),
  kinds: z.array(z.enum(['multiple_choice', 'open'])).min(1, 'Scegli almeno un tipo di domanda').default(['multiple_choice', 'open']),
  source: z.enum(QUIZ_SOURCES).default('all'),
  count: z.number().int().min(1, 'Almeno 1 domanda').max(200, 'Al massimo 200 domande').default(20),
  feedback: z.enum(['immediate', 'end']).default('immediate'),
  /** Parole da cercare nel testo della domanda (tutte devono comparire). */
  keyword: z.string().trim().max(200).default(''),
  /** 0 = senza limite di tempo. */
  timeLimitMinutes: z.number().int().min(0).max(600).default(0),
  scoring: quizScoring.optional(),
  /** Flashcard: si gira la carta e ci si autovaluta (la so / non la so); le risposte contano per il ripasso spaziato. */
  flashcards: z.boolean().default(false)
})
export type NewQuizInput = z.input<typeof newQuizInput>

export const quizAnswerInput = z.union([
  z.object({ type: z.literal('choice'), selected: z.array(z.string().regex(/^[A-Z]$/)).max(26) }),
  /** Domanda aperta: risposta scritta e autovalutazione dopo aver visto la risposta di riferimento. */
  z.object({ type: z.literal('open'), text: z.string().max(8000).default(''), selfAssessment: z.enum(['correct', 'wrong']) }),
  z.object({ type: z.literal('skip') })
])
export type QuizAnswerInput = z.input<typeof quizAnswerInput>

export interface QuizSession {
  id: Id
  kind: QuizKind
  feedback: 'immediate' | 'end'
  title: string
  total: number
  createdAt: Timestamp
  finishedAt: Timestamp | null
  answered: number
  correct: number
  wrong: number
  skipped: number
  /** Limite di tempo in minuti (0 = nessuno) e criteri di punteggio, se impostati. */
  timeLimitMinutes: number
  scoring: QuizScoring | null
  flashcards: boolean
}

/** Punteggio di una sessione con i criteri scelti, arrotondato a due decimali. */
export function quizScore(s: Pick<QuizSession, 'correct' | 'wrong' | 'skipped' | 'scoring'>): number | null {
  if (!s.scoring) return null
  return Math.round((s.correct * s.scoring.correct + s.wrong * s.scoring.wrong + s.skipped * s.scoring.blank) * 100) / 100
}

/** Filtri comuni a quiz, lettura e azzeramento. */
export const questionFilter = z.object({
  paniereIds: z.array(z.string().min(1)).max(500).default([]),
  kinds: z.array(z.enum(['multiple_choice', 'open'])).min(1).default(['multiple_choice', 'open']),
  source: z.enum(QUIZ_SOURCES).default('all'),
  keyword: z.string().trim().max(200).default('')
})
export type QuestionFilter = z.input<typeof questionFilter>

/** Domanda in modalità lettura: testo con la risposta esatta indicata dalla fonte. */
export interface StudyItem {
  questionId: Id
  paniereId: Id
  paniereName: string
  kind: QuestionKind
  text: string
  options: Array<{ letter: string; text: string; correct: boolean }>
  referenceAnswer: string
  marked: boolean
  lastOutcome: 'correct' | 'wrong' | null
  verificationState: VerificationState
  /** Nota personale dell'utente. */
  note: string
}

export interface QuizItemView {
  id: Id
  position: number
  questionId: Id | null
  kind: QuestionKind
  text: string
  options: Array<{ letter: string; text: string }>
  answered: boolean
  outcome: QuizOutcome | null
  selected: string[]
  openAnswer: string
  /** Visibili solo dopo la risposta (subito o a fine sessione, secondo la modalità). */
  expected: string[] | null
  referenceAnswer: string | null
  /** Stato di verifica attuale della domanda: avvisa se la risposta di riferimento è in dubbio. */
  verificationState: VerificationState | null
  /** La domanda è tra le preferite. */
  marked: boolean
  /** Nota personale dell'utente (nascosta durante la simulazione d'esame). */
  note: string
}

export interface QuizView {
  session: QuizSession
  items: QuizItemView[]
}

export interface QuizProgress {
  /** Domande che possono entrare in un quiz (con risposta indicata). */
  eligible: number
  seen: number
  /** Risultato dell'ultima risposta data a ogni domanda. */
  lastCorrect: number
  lastWrong: number
  reviewFlagged: number
  marked: number
  sessions: number
  answeredTotal: number
  byPaniere: Array<{
    paniereId: Id
    paniereName: string
    subjectName: string
    eligible: number
    seen: number
    lastCorrect: number
    lastWrong: number
  }>
}

/**
 * Ripetizione spaziata: dopo una risposta giusta la domanda torna dopo un intervallo che cresce
 * con le risposte giuste consecutive; dopo una sbagliata torna subito.
 */
export const SPACED_INTERVAL_DAYS = [1, 3, 7, 14, 30, 60] as const

/** Risposte date in un giorno (data locale AAAA-MM-GG). */
export interface StudyDay {
  day: string
  correct: number
  wrong: number
}
