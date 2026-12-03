/**
 * Coda di verifica e casi d'uso: accodamento con deduplicazione, esecuzione con tentativi controllati,
 * ripresa dopo interruzioni, revisione manuale e storico.
 */
import { ZodError } from 'zod'
import { notFound, UserFacingError } from '../errors'
import type { Id, Question } from '../model'
import type { QuesitaRepository } from '../repository'
import { inputHash, toVerificationInput } from './input'
import {
  manualReviewInput,
  stateForManualOutcome,
  TemporaryVerificationError,
  VerifierFailure,
  verifierOutput,
  type ImportFlag,
  type JobStatus,
  type QueueSummary,
  type ResultState,
  type Verification,
  type VerificationJob,
  type VerificationMode,
  type VerificationState,
  type Verifier
} from './types'

export interface NewVerification extends Omit<Verification, 'id' | 'createdAt'> {}

/** Persistenza della coda e delle verifiche (adattatore SQLite in src/db/verificationStore.ts). */
export interface VerificationStore {
  getImportFlags(questionId: Id): ImportFlag[]
  setQuestionState(questionId: Id, state: VerificationState): void
  getQuestionState(questionId: Id): VerificationState

  activeJob(questionId: Id): VerificationJob | null
  insertJob(questionId: Id, hash: string, reason: string): VerificationJob
  updateJob(id: Id, patch: Partial<Pick<VerificationJob, 'inputHash' | 'reason' | 'status' | 'attempts' | 'nextAttemptAt' | 'lastError' | 'finishedAt'>>): void
  nextDueJob(now: string): VerificationJob | null
  /** Momento del prossimo tentativo programmato, se esiste. */
  nextScheduledAt(): string | null
  /** Rimette in coda i lavori rimasti "in esecuzione" (app chiusa durante una verifica). */
  requeueRunning(): Id[]
  queuedJobs(): VerificationJob[]
  failedQuestionIds(): Id[]
  countJobs(): Record<JobStatus, number>
  countStates(): Partial<Record<VerificationState, number>>
  /** Domande che non hanno mai avuto una verifica né un lavoro attivo. */
  questionsNeverQueued(): Id[]
  /** Domande la cui ultima verifica non è stata fatta con una delle modalità indicate (o che non ne hanno). */
  questionsLatestModeNotIn(modes: VerificationMode[]): Id[]

  saveVerification(v: NewVerification): Verification
  latestVerification(questionId: Id): Verification | null
  listVerifications(questionId: Id): Verification[]
}

export interface VerificationOptions {
  now?: () => Date
  /** Verificatori in ordine di preferenza: si usa il primo disponibile. Può cambiare con le impostazioni. */
  verifiers: Verifier[] | (() => Verifier[])
  isPaused: () => boolean
  maxAttempts?: number
  timeoutMs?: number
  /** Attesa base tra un tentativo e il successivo (raddoppia a ogni errore). */
  retryBaseMs?: number
}

export type EnqueueResult = 'queued' | 'updated' | 'running' | 'unchanged'

export interface QuestionVerificationView {
  state: VerificationState
  current: Verification | null
  history: Verification[]
  job: VerificationJob | null
  /** true se la domanda è cambiata dopo l'ultima verifica mostrata. */
  stale: boolean
}

export function createVerificationService(store: VerificationStore, repo: QuesitaRepository, opts: VerificationOptions) {
  const now = () => (opts.now ? opts.now() : new Date())
  const iso = () => now().toISOString()
  const maxAttempts = opts.maxAttempts ?? 3
  const timeoutMs = opts.timeoutMs ?? 60_000
  const retryBaseMs = opts.retryBaseMs ?? 30_000

  const inputFor = (q: Question) => toVerificationInput(q, store.getImportFlags(q.id))
  const stateAfterJob = (questionId: Id): VerificationState => store.latestVerification(questionId)?.status ?? 'none'

  async function pickVerifier(skip: Verifier[] = []): Promise<{ verifier: Verifier | null; reasons: string[] }> {
    const reasons: string[] = []
    const list = typeof opts.verifiers === 'function' ? opts.verifiers() : opts.verifiers
    for (const v of list) {
      if (skip.includes(v)) continue
      const a = await v.availability()
      if (a.available) return { verifier: v, reasons }
      reasons.push(`${v.label}: ${a.reason ?? 'non disponibile'}`)
    }
    return { verifier: null, reasons }
  }

  function enqueue(questionId: Id, reason: string, force = false): EnqueueResult {
    const q = repo.getQuestion(questionId)
    if (!q) throw notFound('Domanda')
    const hash = inputHash(inputFor(q))
    const active = store.activeJob(questionId)
    if (active?.status === 'running') return 'running'
    if (active) {
      store.updateJob(active.id, { inputHash: hash, reason, nextAttemptAt: iso() })
      return 'updated'
    }
    if (!force && store.latestVerification(questionId)?.inputHash === hash) return 'unchanged'
    store.insertJob(questionId, hash, reason)
    store.setQuestionState(questionId, 'pending')
    return 'queued'
  }

  function failAttempt(job: VerificationJob, message: string, retryable = true) {
    const attempts = job.attempts + 1
    if (retryable && attempts < maxAttempts) {
      const wait = retryBaseMs * 2 ** (attempts - 1)
      store.updateJob(job.id, {
        status: 'queued',
        attempts,
        lastError: message,
        nextAttemptAt: new Date(now().getTime() + wait).toISOString()
      })
    } else {
      store.updateJob(job.id, { status: 'failed', attempts, lastError: message, finishedAt: iso() })
    }
    store.setQuestionState(job.questionId, 'temp_error')
  }

  async function runWithTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new TemporaryVerificationError('Tempo massimo superato'))
      }, timeoutMs)
    })
    try {
      return await Promise.race([fn(controller.signal), timeout])
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    enqueue,

    /** Accoda più domande (es. dopo un'importazione). */
    enqueueMany(ids: Id[], reason: string): number {
      let n = 0
      for (const id of ids) if (enqueue(id, reason) === 'queued') n++
      return n
    },

    /** Richiesta esplicita dell'utente: verifica di nuovo anche se la domanda non è cambiata. */
    requestVerification(questionId: unknown): QuestionVerificationView {
      if (typeof questionId !== 'string') throw notFound('Domanda')
      enqueue(questionId, 'richiesta', true)
      return this.getForQuestion(questionId)
    },

    /** Dopo un riavvio: riprende i lavori interrotti e accoda le domande mai verificate. */
    recover(): { requeued: number; backfilled: number } {
      const requeued = store.requeueRunning()
      for (const id of requeued) store.setQuestionState(id, 'pending')
      let backfilled = 0
      for (const id of store.questionsNeverQueued()) if (enqueue(id, 'recupero') === 'queued') backfilled++
      return { requeued: requeued.length, backfilled }
    },

    /** Esegue il prossimo lavoro pronto. Restituisce false se non c'è nulla da fare. */
    async processNext(): Promise<boolean> {
      const job = store.nextDueJob(iso())
      if (!job) return false
      const q = repo.getQuestion(job.questionId)
      if (!q) {
        store.updateJob(job.id, { status: 'cancelled', finishedAt: iso() })
        return true
      }
      store.updateJob(job.id, { status: 'running' })
      store.setQuestionState(job.questionId, 'processing')

      const input = inputFor(q)
      const first = await pickVerifier()
      if (!first.verifier) {
        failAttempt(job, `Nessun verificatore disponibile. ${first.reasons.join('; ')}`)
        return true
      }
      let verifier: Verifier = first.verifier
      try {
        let raw: unknown
        try {
          raw = await runWithTimeout((signal) => verifier.verify(input, signal))
        } catch (e) {
          // Cloud momentaneamente non disponibile (es. sovraccarico): si prova subito l'AI locale, se c'è.
          if (!(e instanceof TemporaryVerificationError) || verifier.mode !== 'cloud') throw e
          const next = await pickVerifier([verifier])
          if (!next.verifier || next.verifier.mode !== 'local') throw e
          verifier = next.verifier
          raw = await runWithTimeout((signal) => verifier.verify(input, signal))
        }
        const out = verifierOutput.parse(raw)
        store.saveVerification({
          questionId: q.id,
          inputHash: job.inputHash,
          status: out.status,
          outcome: out.outcome,
          mode: verifier.mode,
          provider: out.provider ?? verifier.label,
          model: out.model,
          confidence: out.confidence,
          explanation: out.explanation,
          suggestedAnswer: out.suggestedAnswer,
          findings: out.findings,
          timeSensitive: out.timeSensitive,
          sources: out.sources
        })
        store.updateJob(job.id, { status: 'done', attempts: job.attempts + 1, lastError: null, finishedAt: iso() })
        store.setQuestionState(q.id, out.status)
        // La domanda è stata modificata durante la verifica: si riparte con il contenuto nuovo.
        const current = repo.getQuestion(q.id)
        if (current && inputHash(inputFor(current)) !== job.inputHash) enqueue(q.id, 'modifica')
      } catch (e) {
        const message =
          e instanceof ZodError
            ? 'Il verificatore ha restituito un risultato non valido'
            : e instanceof VerifierFailure
              ? e.message
              : 'Errore del verificatore'
        failAttempt(job, message, !(e instanceof VerifierFailure) || e.retryable)
      }
      return true
    },

    nextScheduledAt: () => store.nextScheduledAt(),
    queuedCount: () => store.countJobs().queued,

    /** Domande non ancora valutate con le modalità indicate (le revisioni manuali vanno sempre escluse dal chiamante). */
    countLatestModeNotIn: (modes: VerificationMode[]) => store.questionsLatestModeNotIn(modes).length,

    /** Accoda, su richiesta esplicita, le domande non ancora valutate con le modalità indicate. */
    enqueueLatestModeNotIn(modes: VerificationMode[], reason: string, max = Infinity): number {
      let n = 0
      for (const id of store.questionsLatestModeNotIn(modes)) {
        if (n >= max) break
        const r = enqueue(id, reason, true)
        if (r === 'queued' || r === 'updated') n++
      }
      return n
    },

    /** Annulla i lavori in attesa. Le domande tornano allo stato dell'ultima verifica. */
    cancelQueued(): number {
      const jobs = store.queuedJobs()
      for (const j of jobs) {
        store.updateJob(j.id, { status: 'cancelled', finishedAt: iso() })
        store.setQuestionState(j.questionId, stateAfterJob(j.questionId))
      }
      return jobs.length
    },

    /** Riprova le domande i cui tentativi sono esauriti. */
    retryFailed(): number {
      let n = 0
      for (const id of store.failedQuestionIds()) {
        if (store.getQuestionState(id) === 'temp_error' && enqueue(id, 'nuovo tentativo', true) === 'queued') n++
      }
      return n
    },

    /** Revisione manuale: esito, spiegazione e fonti dell'utente. Non modifica la risposta originale. */
    manualReview(questionId: unknown, input: unknown): QuestionVerificationView {
      if (typeof questionId !== 'string') throw notFound('Domanda')
      const q = repo.getQuestion(questionId)
      if (!q) throw notFound('Domanda')
      const r = manualReviewInput.parse(input)
      if (r.outcome !== 'unverifiable' && !r.explanation && r.sources.length === 0) {
        throw new UserFacingError('Scrivi una spiegazione o indica almeno una fonte per motivare l’esito.', 'validation', {
          explanation: 'Motiva l’esito con una spiegazione o una fonte'
        })
      }
      const active = store.activeJob(q.id)
      if (active?.status === 'queued') store.updateJob(active.id, { status: 'cancelled', finishedAt: iso() })
      const status: ResultState = stateForManualOutcome(r.outcome)
      store.saveVerification({
        questionId: q.id,
        inputHash: inputHash(inputFor(q)),
        status,
        outcome: r.outcome,
        mode: 'manual',
        provider: 'Revisione dell’utente',
        model: '',
        confidence: null,
        explanation: r.explanation,
        suggestedAnswer: r.suggestedAnswer,
        findings: [],
        timeSensitive: r.timeSensitive,
        sources: r.sources
      })
      store.setQuestionState(q.id, active?.status === 'running' ? 'processing' : status)
      return this.getForQuestion(q.id)
    },

    getForQuestion(questionId: unknown): QuestionVerificationView {
      if (typeof questionId !== 'string') throw notFound('Domanda')
      const q = repo.getQuestion(questionId)
      if (!q) throw notFound('Domanda')
      const history = store.listVerifications(q.id)
      const current = history[0] ?? null
      return {
        state: store.getQuestionState(q.id),
        current,
        history,
        job: store.activeJob(q.id) ?? null,
        stale: current !== null && current.inputHash !== inputHash(inputFor(q))
      }
    },

    async summary(): Promise<QueueSummary> {
      const jobs = store.countJobs()
      const states = store.countStates()
      const { verifier } = await pickVerifier()
      const byState = Object.fromEntries(
        (['none', 'pending', 'processing', 'verified', 'partial', 'review', 'unverifiable', 'temp_error'] as const).map((s) => [
          s,
          states[s] ?? 0
        ])
      ) as QueueSummary['byState']
      return {
        paused: opts.isPaused(),
        queued: jobs.queued,
        running: jobs.running,
        failed: jobs.failed,
        byState,
        activeVerifier: verifier ? { id: verifier.id, label: verifier.label, mode: verifier.mode } : null
      }
    }
  }
}

export type VerificationService = ReturnType<typeof createVerificationService>
