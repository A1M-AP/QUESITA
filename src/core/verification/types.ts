/**
 * Verifica delle risposte: stati, esiti, contratto dei verificatori e input validati.
 *
 * Principi:
 * - la risposta originale (dal documento o inserita a mano) non viene mai modificata dalla verifica;
 * - un esito incerto o senza evidenze resta incerto: non viene ridotto a vero/falso;
 * - nessuna fonte, citazione o link viene inventato: le fonti vengono solo dal verificatore o dall'utente.
 */
import { z } from 'zod'
import type { Id, QuestionKind, Timestamp } from '../model'

/** Stato di verifica di una domanda, come mostrato all'utente. */
export const VERIFICATION_STATES = [
  'none',
  'pending',
  'processing',
  'verified',
  'partial',
  'review',
  'unverifiable',
  'temp_error'
] as const
export type VerificationState = (typeof VERIFICATION_STATES)[number]

export const STATE_LABEL: Record<VerificationState, string> = {
  none: 'Non in coda',
  pending: 'In attesa',
  processing: 'In elaborazione',
  verified: 'Verificata',
  partial: 'Verifica parziale',
  review: 'Da rivedere',
  unverifiable: 'Non verificabile',
  temp_error: 'Errore temporaneo'
}

/** Stati di una verifica completata (salvata nello storico). */
export const RESULT_STATES = ['verified', 'partial', 'review', 'unverifiable'] as const
export type ResultState = (typeof RESULT_STATES)[number]

export const OUTCOMES = ['confirmed', 'likely_correct', 'likely_wrong', 'ambiguous', 'unverifiable'] as const
export type Outcome = (typeof OUTCOMES)[number]

export const OUTCOME_LABEL: Record<Outcome, string> = {
  confirmed: 'Confermata',
  likely_correct: 'Probabilmente corretta',
  likely_wrong: 'Probabilmente errata',
  ambiguous: 'Ambigua',
  unverifiable: 'Non verificabile'
}

export const MODES = ['none', 'local', 'cloud', 'combined', 'manual'] as const
export type VerificationMode = (typeof MODES)[number]

export const MODE_LABEL: Record<VerificationMode, string> = {
  none: 'Senza AI (controlli locali)',
  local: 'AI locale',
  cloud: 'AI cloud',
  combined: 'Locale e cloud',
  manual: 'Revisione manuale'
}

export const SOURCE_KINDS = ['document', 'book', 'web', 'law', 'notes', 'other'] as const
export type SourceKind = (typeof SOURCE_KINDS)[number]

export const SOURCE_KIND_LABEL: Record<SourceKind, string> = {
  document: 'Documento',
  book: 'Libro o dispensa',
  web: 'Pagina web',
  law: 'Norma',
  notes: 'Appunti',
  other: 'Altro'
}

export interface VerificationSource {
  kind: SourceKind
  title: string
  reference: string
  excerpt: string
}

/** Osservazione puntuale della verifica (contraddizioni, ambiguità, informazioni mancanti…). */
export interface Finding {
  code: string
  message: string
}

export interface Verification {
  id: Id
  questionId: Id
  inputHash: string
  status: ResultState
  outcome: Outcome
  mode: VerificationMode
  provider: string
  model: string
  confidence: number | null
  explanation: string
  suggestedAnswer: string
  findings: Finding[]
  timeSensitive: boolean
  sources: VerificationSource[]
  createdAt: Timestamp
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

export interface VerificationJob {
  id: Id
  questionId: Id
  inputHash: string
  reason: string
  status: JobStatus
  attempts: number
  nextAttemptAt: Timestamp
  lastError: string | null
  createdAt: Timestamp
  updatedAt: Timestamp
  finishedAt: Timestamp | null
}

/** Segnalazione dell'importazione conservata sulla domanda (es. risposta incerta nel documento). */
export interface ImportFlag {
  code: string
  message: string
  /** Per la risposta presa dalla regola del documento: l'opzione assegnata (da 0). */
  option?: number
}

/** Cosa riceve un verificatore. È un dato: non contiene istruzioni di sistema. */
export interface VerificationInput {
  questionId: Id
  kind: QuestionKind
  text: string
  options: Array<{ letter: string; text: string; isOriginalCorrect: boolean }>
  /** Risposta originale in forma leggibile: lettere per la scelta multipla, testo per le aperte. */
  originalAnswer: string
  importFlags: ImportFlag[]
}

/** Output strutturato che ogni verificatore deve produrre; viene validato prima di essere salvato. */
export const verifierOutput = z
  .object({
    status: z.enum(RESULT_STATES),
    outcome: z.enum(OUTCOMES),
    confidence: z.number().min(0).max(1).nullable(),
    explanation: z.string().max(8000),
    suggestedAnswer: z.string().max(8000).default(''),
    findings: z.array(z.object({ code: z.string().max(60), message: z.string().max(1000) })).max(30).default([]),
    timeSensitive: z.boolean().default(false),
    sources: z
      .array(
        z.object({
          kind: z.enum(SOURCE_KINDS),
          title: z.string().min(1).max(300),
          reference: z.string().max(1000).default(''),
          excerpt: z.string().max(2000).default('')
        })
      )
      .max(20)
      .default([]),
    model: z.string().max(200).default(''),
    /** Nome del provider effettivamente usato, se il verificatore ne gestisce più di uno. */
    provider: z.string().max(200).optional()
  })
  .superRefine((o, ctx) => {
    // Un esito positivo o negativo senza alcuna fonte non può essere "verificato".
    if (o.status === 'verified' && o.sources.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['sources'], message: 'Una verifica completa richiede almeno una fonte' })
    }
    if (o.outcome === 'unverifiable' && o.status === 'verified') {
      ctx.addIssue({ code: 'custom', path: ['status'], message: 'Esito non verificabile incoerente con lo stato' })
    }
  })
export type VerifierOutput = z.output<typeof verifierOutput>

/**
 * Errore di un verificatore con un messaggio leggibile dall'utente (mai dati sensibili).
 * retryable=false: inutile ritentare (es. chiave rifiutata), il lavoro va subito in errore.
 */
export class VerifierFailure extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message)
    this.name = 'VerifierFailure'
  }
}

/** Errore temporaneo (rete, limiti, timeout): il lavoro verrà ritentato. */
export class TemporaryVerificationError extends VerifierFailure {
  constructor(message: string) {
    super(message, true)
    this.name = 'TemporaryVerificationError'
  }
}

export interface VerifierAvailability {
  available: boolean
  /** Motivo leggibile se non disponibile (es. "nessuna chiave configurata", "offline"). */
  reason?: string
}

/**
 * Adattatore di verifica. Ogni provider (nessuna AI, locale, cloud) implementa questo contratto;
 * il dominio non conosce marchi o modelli specifici.
 */
export interface Verifier {
  id: string
  label: string
  mode: Exclude<VerificationMode, 'manual' | 'combined'>
  availability(): Promise<VerifierAvailability> | VerifierAvailability
  verify(input: VerificationInput, signal: AbortSignal): Promise<unknown>
}

/** Revisione manuale inserita dall'utente. */
export const manualReviewInput = z.object({
  outcome: z.enum(OUTCOMES),
  explanation: z.string().trim().max(8000).default(''),
  suggestedAnswer: z.string().trim().max(8000).default(''),
  timeSensitive: z.boolean().default(false),
  sources: z
    .array(
      z.object({
        kind: z.enum(SOURCE_KINDS),
        title: z.string().trim().min(1, 'Indica il titolo della fonte').max(300),
        reference: z.string().trim().max(1000).default(''),
        excerpt: z.string().trim().max(2000).default('')
      })
    )
    .max(20)
    .default([])
})
export type ManualReviewInput = z.input<typeof manualReviewInput>

/** Stato mostrato per l'esito di una revisione manuale. */
export function stateForManualOutcome(outcome: Outcome): ResultState {
  if (outcome === 'ambiguous') return 'partial'
  if (outcome === 'unverifiable') return 'unverifiable'
  return 'verified'
}

export interface QueueSummary {
  paused: boolean
  queued: number
  running: number
  failed: number
  byState: Record<VerificationState, number>
  /** Verificatore che verrà usato ora, con il motivo se nessuno è disponibile. */
  activeVerifier: { id: string; label: string; mode: VerificationMode } | null
}
