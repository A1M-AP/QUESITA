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
export const QUIZ_SOURCES = ['all', 'wrong', 'review', 'unseen'] as const
export type QuizSource = (typeof QUIZ_SOURCES)[number]
export const QUIZ_SOURCE_LABEL: Record<QuizSource, string> = {
  all: 'Tutte le domande con risposta',
  wrong: 'Sbagliate l’ultima volta',
  review: 'Segnalate “da rivedere” dalla verifica',
  unseen: 'Mai affrontate'
}

export const QUIZ_OUTCOMES = ['correct', 'wrong', 'skipped'] as const
export type QuizOutcome = (typeof QUIZ_OUTCOMES)[number]

export const newQuizInput = z.object({
  kind: z.enum(QUIZ_KINDS).default('practice'),
  /** Vuoto = tutti i panieri. */
  paniereIds: z.array(z.string().min(1)).max(500).default([]),
  kinds: z.array(z.enum(['multiple_choice', 'open'])).min(1, 'Scegli almeno un tipo di domanda').default(['multiple_choice', 'open']),
  source: z.enum(QUIZ_SOURCES).default('all'),
  count: z.number().int().min(1, 'Almeno 1 domanda').max(200, 'Al massimo 200 domande').default(20),
  feedback: z.enum(['immediate', 'end']).default('immediate')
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
