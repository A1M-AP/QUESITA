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

/**
 * Paniere: raccolta di domande. Può stare in una materia, direttamente in un corso
 * oppure da solo (senza corso né materia), per esercitarsi senza organizzare nulla.
 */
export interface Paniere extends Tracked {
  courseId: Id | null
  subjectId: Id | null
  name: string
  description: string
}

/** Paniere con conteggio delle domande e percorso leggibile ("" dove manca). */
export interface PaniereWithPath extends Paniere {
  questionCount: number
  subjectName: string
  courseName: string
}

/** Tipi di impegno dell'agenda personale. */
export const AGENDA_KINDS = ['webinar', 'lezione', 'studio', 'scadenza', 'appuntamento', 'altro'] as const
export type AgendaKind = (typeof AGENDA_KINDS)[number]
export const AGENDA_KIND_LABEL: Record<AgendaKind, string> = {
  webinar: 'Webinar',
  lezione: 'Lezione',
  studio: 'Studio',
  scadenza: 'Scadenza',
  appuntamento: 'Appuntamento',
  altro: 'Altro'
}

/** Ripetizione di un impegno. */
export const RECURRENCES = ['none', 'daily', 'weekly', 'biweekly', 'monthly'] as const
export type Recurrence = (typeof RECURRENCES)[number]
export const RECURRENCE_LABEL: Record<Recurrence, string> = {
  none: 'Non si ripete',
  daily: 'Ogni giorno',
  weekly: 'Ogni settimana',
  biweekly: 'Ogni due settimane',
  monthly: 'Ogni mese'
}
/** Anticipi proposti per il promemoria di un impegno, in minuti. */
export const REMINDER_CHOICES = [0, 5, 15, 30, 60, 120, 1440] as const

/** Impegno dell'agenda personale (webinar, lezioni, scadenze…). */
export interface AgendaEvent extends Tracked {
  title: string
  kind: AgendaKind
  /** AAAA-MM-GG */
  date: string
  /** HH:MM, se indicato. */
  startTime: string | null
  endTime: string | null
  /** Luogo o link. */
  location: string
  notes: string
  subjectId: Id | null
  recurrence: Recurrence
  /** Ultimo giorno della serie (compreso), se indicato. */
  recurrenceUntil: string | null
  /** Minuti di anticipo del promemoria di Windows; null = nessun promemoria. */
  reminderMinutes: number | null
  /** Per le ripetizioni: data del primo impegno della serie (date è il giorno della ripetizione). */
  seriesDate: string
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
  subjectId: id.nullable().default(null),
  courseId: id.nullable().default(null),
  name: requiredName,
  description: optionalText(2_000)
})
export type PaniereInput = z.input<typeof paniereInput>

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data non valida (AAAA-MM-GG)')
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Data non valida')
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Ora non valida (HH:MM)')
  .nullable()
  .default(null)

export const agendaEventInput = z
  .object({
    title: requiredName,
    kind: z.enum(AGENDA_KINDS).default('altro'),
    date: isoDate,
    startTime: time,
    endTime: time,
    location: optionalText(1_000),
    notes: optionalText(2_000),
    subjectId: id.nullable().default(null),
    recurrence: z.enum(RECURRENCES).default('none'),
    recurrenceUntil: isoDate.nullable().default(null),
    reminderMinutes: z.number().int().min(0).max(10_080).nullable().default(null)
  })
  .superRefine((e, ctx) => {
    if (e.recurrenceUntil && e.recurrenceUntil < e.date) {
      ctx.addIssue({ code: 'custom', path: ['recurrenceUntil'], message: 'La fine della ripetizione deve essere dopo il primo giorno' })
    }
    if (e.endTime && !e.startTime) ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'Indica anche l’ora di inizio' })
    if (e.endTime && e.startTime && e.endTime <= e.startTime) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'La fine deve essere dopo l’inizio' })
    }
  })
export type AgendaEventInput = z.input<typeof agendaEventInput>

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
  /** true: solo domande senza risposta indicata. */
  withoutAnswer: z.boolean().optional(),
  limit: z.number().int().min(1).max(1000).default(200)
})
export type QuestionFilter = z.input<typeof questionFilter>

/** Lettera per la posizione di un'opzione: 0 → A, 1 → B, ... */
export function optionLetter(position: number): string {
  return String.fromCharCode(65 + position)
}
