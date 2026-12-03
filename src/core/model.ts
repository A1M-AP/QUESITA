/**
 * Modello di dominio di QUESITA.
 *
 * Questo modulo non dipende da Electron, dal database o dall'interfaccia:
 * potrà essere riusato così com'è da un futuro backend SaaS.
 */
import { VERIFICATION_STATES, type VerificationState } from './verification/types'
import { z } from 'zod'

export type Id = string
/** Data e ora in formato ISO 8601 (UTC). */
export type Timestamp = string

interface Tracked {
  id: Id
  createdAt: Timestamp
  updatedAt: Timestamp
}

/** Corso di laurea o percorso di studio. */
export interface Course extends Tracked {
  name: string
  description: string
}

/** Materia (insegnamento) appartenente a un corso. */
export interface Subject extends Tracked {
  courseId: Id
  name: string
  description: string
}

/** Esame o appello di una materia. */
export interface Exam extends Tracked {
  subjectId: Id
  name: string
  /** Data dell'appello in formato AAAA-MM-GG, se nota. */
  date: string | null
  notes: string
}

/** Paniere: raccolta di domande di una materia. */
export interface Paniere extends Tracked {
  subjectId: Id
  name: string
  description: string
}

export const QUESTION_KINDS = ['multiple_choice', 'open'] as const
export type QuestionKind = (typeof QUESTION_KINDS)[number]

/** Provenienza della domanda. */
export const QUESTION_ORIGINS = ['manual', 'csv', 'pdf'] as const
export type QuestionOrigin = (typeof QUESTION_ORIGINS)[number]

export interface QuestionOption {
  id: Id
  questionId: Id
  position: number
  text: string
  /**
   * Indica se l'opzione è marcata come corretta nella fonte originale
   * (inserimento manuale o documento importato). NON è un esito di verifica.
   */
  isOriginalCorrect: boolean
}

export interface Question extends Tracked {
  paniereId: Id
  kind: QuestionKind
  text: string
  /**
   * Risposta originale per le domande aperte, così come fornita dalla fonte.
   * Resta distinta da qualunque verifica futura.
   */
  originalAnswerText: string
  notes: string
  origin: QuestionOrigin
  options: QuestionOption[]
  /** Dati di provenienza per le domande importate da file. */
  importInfo: QuestionImportInfo | null
  /** Stato di verifica corrente (il dettaglio è nel servizio di verifica). */
  verificationState: VerificationState
}

export interface QuestionImportInfo {
  batchId: string | null
  fileName: string
  /** Posizione leggibile nel file, es. "pag. 3, domanda 12". */
  ref: string
  confidence: number | null
  /** Risposta come trovata nel documento ("" se assente). Resta invariata anche se poi la modifichi. */
  extractedAnswer: string
}

/** Riepilogo usato negli elenchi, con il percorso Corso › Materia › Paniere. */
export interface QuestionListItem {
  id: Id
  paniereId: Id
  paniereName: string
  subjectName: string
  courseName: string
  kind: QuestionKind
  origin: QuestionOrigin
  text: string
  optionCount: number
  hasOriginalAnswer: boolean
  updatedAt: Timestamp
  verificationState: VerificationState
}

export interface DashboardSummary {
  counts: { courses: number; subjects: number; panieri: number; questions: number; exams: number }
  recentPanieri: Array<Paniere & { subjectName: string; courseName: string; questionCount: number }>
  upcomingExams: Array<Exam & { subjectName: string }>
}

/** Quante entità dipendenti verrebbero eliminate insieme a un elemento. */
export interface DeleteImpact {
  /** Lezioni (con i file allegati) che verrebbero eliminate. */
  lessons: number
  subjects: number
  exams: number
  panieri: number
  questions: number
}

// ---------------------------------------------------------------------------
// Validazione degli input
// ---------------------------------------------------------------------------

const MAX_NAME = 200
const MAX_TEXT = 20_000

/** Rimuove spazi iniziali e finali senza alterare il contenuto. */
const trimmed = (max: number) => z.string().transform((s) => s.trim()).pipe(z.string().max(max))
const requiredName = z
  .string()
  .transform((s) => s.trim())
  .pipe(z.string().min(1, 'Il nome è obbligatorio').max(MAX_NAME, `Massimo ${MAX_NAME} caratteri`))
const optionalText = (max = MAX_TEXT) => trimmed(max).default('')
const id = z.string().min(1).max(100)

export const courseInput = z.object({
  name: requiredName,
  description: optionalText(2_000)
})
export type CourseInput = z.input<typeof courseInput>

export const subjectInput = z.object({
  courseId: id,
  name: requiredName,
  description: optionalText(2_000)
})
export type SubjectInput = z.input<typeof subjectInput>

export const examInput = z.object({
  subjectId: id,
  name: requiredName,
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data non valida (AAAA-MM-GG)')
    .refine((s) => !Number.isNaN(Date.parse(s)), 'Data non valida')
    .nullable()
    .default(null),
  notes: optionalText(2_000)
})
export type ExamInput = z.input<typeof examInput>

export const paniereInput = z.object({
  subjectId: id,
  name: requiredName,
  description: optionalText(2_000)
})
export type PaniereInput = z.input<typeof paniereInput>

export const optionInput = z.object({
  text: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1, 'Il testo dell’opzione è obbligatorio').max(MAX_TEXT)),
  isOriginalCorrect: z.boolean().default(false)
})

export const questionInput = z
  .object({
    paniereId: id,
    kind: z.enum(QUESTION_KINDS),
    text: z
      .string()
      .transform((s) => s.trim())
      .pipe(z.string().min(1, 'Il testo della domanda è obbligatorio').max(MAX_TEXT)),
    originalAnswerText: optionalText(),
    notes: optionalText(),
    options: z.array(optionInput).max(26, 'Massimo 26 opzioni').default([])
  })
  .superRefine((q, ctx) => {
    if (q.kind === 'multiple_choice') {
      if (q.options.length < 2) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Servono almeno 2 opzioni' })
      }
      if (q.originalAnswerText !== '') {
        ctx.addIssue({
          code: 'custom',
          path: ['originalAnswerText'],
          message: 'Per la scelta multipla indica la risposta marcando un’opzione'
        })
      }
    } else if (q.options.length > 0) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Una domanda aperta non ha opzioni' })
    }
  })
export type QuestionInput = z.input<typeof questionInput>
export type ValidQuestionInput = z.output<typeof questionInput>

export const questionFilter = z.object({
  search: trimmed(200).default(''),
  courseId: id.optional(),
  subjectId: id.optional(),
  paniereId: id.optional(),
  kind: z.enum(QUESTION_KINDS).optional(),
  verificationState: z.enum(VERIFICATION_STATES).optional(),
  limit: z.number().int().min(1).max(1000).default(200)
})
export type QuestionFilter = z.input<typeof questionFilter>

/** Lettera per la posizione di un'opzione: 0 → A, 1 → B, ... */
export function optionLetter(position: number): string {
  return String.fromCharCode(65 + position)
}
