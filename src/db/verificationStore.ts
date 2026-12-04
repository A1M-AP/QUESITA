import { randomUUID } from 'node:crypto'
import type { Id } from '../core/model'
import type { NewVerification, VerificationStore } from '../core/verification/service'
import type {
  Finding,
  ImportFlag,
  JobStatus,
  Verification,
  VerificationJob,
  VerificationMode,
  VerificationSource,
  VerificationState
} from '../core/verification/types'
import { transaction, type Db } from './database'

type Row = Record<string, unknown>

const parseJson = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === 'string' ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}

const toJob = (r: Row): VerificationJob => ({
  id: String(r.id),
  questionId: String(r.question_id),
  inputHash: String(r.input_hash),
  reason: String(r.reason),
  status: String(r.status) as JobStatus,
  attempts: Number(r.attempts),
  nextAttemptAt: String(r.next_attempt_at),
  lastError: r.last_error === null || r.last_error === undefined ? null : String(r.last_error),
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
  finishedAt: r.finished_at ? String(r.finished_at) : null
})

export class SqliteVerificationStore implements VerificationStore {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString()
  ) {}

  private all(sql: string, ...p: Array<string | number | null>): Row[] {
    return this.db.prepare(sql).all(...p) as Row[]
  }
  private one(sql: string, ...p: Array<string | number | null>): Row | undefined {
    return this.db.prepare(sql).get(...p) as Row | undefined
  }

  getImportFlags(questionId: Id): ImportFlag[] {
    const r = this.one('SELECT import_flags FROM questions WHERE id = ?', questionId)
    const flags = parseJson<unknown>(r?.import_flags, [])
    return Array.isArray(flags)
      ? flags.filter((f): f is ImportFlag => !!f && typeof f.code === 'string' && typeof f.message === 'string')
      : []
  }

  /** Aggiunge (o sostituisce, se ha lo stesso codice) una segnalazione sulla domanda. */
  setImportFlag(questionId: Id, flag: ImportFlag): void {
    const flags = this.getImportFlags(questionId).filter((f) => f.code !== flag.code)
    flags.push(flag)
    this.db.prepare('UPDATE questions SET import_flags = ? WHERE id = ?').run(JSON.stringify(flags), questionId)
  }

  setQuestionState(questionId: Id, state: VerificationState): void {
    this.db.prepare('UPDATE questions SET verification_status = ? WHERE id = ?').run(state, questionId)
  }

  getQuestionState(questionId: Id): VerificationState {
    const r = this.one('SELECT verification_status FROM questions WHERE id = ?', questionId)
    return (r ? String(r.verification_status) : 'none') as VerificationState
  }

  activeJob(questionId: Id): VerificationJob | null {
    const r = this.one(
      "SELECT * FROM verification_jobs WHERE question_id = ? AND status IN ('queued', 'running')",
      questionId
    )
    return r ? toJob(r) : null
  }

  insertJob(questionId: Id, hash: string, reason: string): VerificationJob {
    const id = randomUUID()
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO verification_jobs (id, question_id, input_hash, reason, status, attempts, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'queued', 0, ?, ?, ?)`
      )
      .run(id, questionId, hash, reason, now, now, now)
    return toJob(this.one('SELECT * FROM verification_jobs WHERE id = ?', id)!)
  }

  updateJob(id: Id, patch: Parameters<VerificationStore['updateJob']>[1]): void {
    const cols: Record<string, string> = {
      inputHash: 'input_hash',
      reason: 'reason',
      status: 'status',
      attempts: 'attempts',
      nextAttemptAt: 'next_attempt_at',
      lastError: 'last_error',
      finishedAt: 'finished_at'
    }
    const sets: string[] = []
    const values: Array<string | number | null> = []
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || !cols[k]) continue
      sets.push(`${cols[k]} = ?`)
      values.push(v as string | number | null)
    }
    sets.push('updated_at = ?')
    values.push(this.now())
    this.db.prepare(`UPDATE verification_jobs SET ${sets.join(', ')} WHERE id = ?`).run(...values, id)
  }

  nextDueJob(now: string): VerificationJob | null {
    const r = this.one(
      `SELECT * FROM verification_jobs WHERE status = 'queued' AND next_attempt_at <= ?
       ORDER BY next_attempt_at, created_at LIMIT 1`,
      now
    )
    return r ? toJob(r) : null
  }

  nextScheduledAt(): string | null {
    const r = this.one("SELECT MIN(next_attempt_at) t FROM verification_jobs WHERE status = 'queued'")
    return r?.t ? String(r.t) : null
  }

  requeueRunning(): Id[] {
    return transaction(this.db, () => {
      const ids = this.all("SELECT question_id FROM verification_jobs WHERE status = 'running'").map((r) =>
        String(r.question_id)
      )
      this.db
        .prepare("UPDATE verification_jobs SET status = 'queued', next_attempt_at = ?, updated_at = ? WHERE status = 'running'")
        .run(this.now(), this.now())
      return ids
    })
  }

  queuedJobs(): VerificationJob[] {
    return this.all("SELECT * FROM verification_jobs WHERE status = 'queued'").map(toJob)
  }

  failedQuestionIds(): Id[] {
    return this.all(
      `SELECT DISTINCT j.question_id FROM verification_jobs j
       WHERE j.status = 'failed' AND NOT EXISTS (
         SELECT 1 FROM verification_jobs a WHERE a.question_id = j.question_id AND a.status IN ('queued', 'running'))`
    ).map((r) => String(r.question_id))
  }

  countJobs(): Record<JobStatus, number> {
    const out: Record<JobStatus, number> = { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 }
    for (const r of this.all('SELECT status, COUNT(*) n FROM verification_jobs GROUP BY status')) {
      out[String(r.status) as JobStatus] = Number(r.n)
    }
    // I lavori falliti contano solo se la domanda è ancora in errore.
    out.failed = this.failedQuestionIds().length
    return out
  }

  countStates(): Partial<Record<VerificationState, number>> {
    const out: Partial<Record<VerificationState, number>> = {}
    for (const r of this.all('SELECT verification_status s, COUNT(*) n FROM questions GROUP BY verification_status')) {
      out[String(r.s) as VerificationState] = Number(r.n)
    }
    return out
  }

  questionsNeverQueued(): Id[] {
    return this.all(
      `SELECT q.id FROM questions q
       WHERE NOT EXISTS (SELECT 1 FROM verifications v WHERE v.question_id = q.id)
         AND NOT EXISTS (SELECT 1 FROM verification_jobs j WHERE j.question_id = q.id)
       ORDER BY q.created_at`
    ).map((r) => String(r.id))
  }

  questionsLatestModeNotIn(modes: VerificationMode[]): Id[] {
    const placeholders = modes.map(() => '?').join(', ') || "''"
    return this.all(
      `SELECT q.id FROM questions q
       WHERE COALESCE((SELECT v.mode FROM verifications v WHERE v.question_id = q.id ORDER BY v.created_at DESC LIMIT 1), '')
             NOT IN (${placeholders})
       ORDER BY q.created_at`,
      ...modes
    ).map((r) => String(r.id))
  }

  saveVerification(v: NewVerification): Verification {
    const id = randomUUID()
    // Due verifiche nello stesso millisecondo restano ordinate.
    const last = this.one('SELECT MAX(created_at) t FROM verifications WHERE question_id = ?', v.questionId)
    let createdAt = this.now()
    if (last?.t && String(last.t) >= createdAt) createdAt = new Date(new Date(String(last.t)).getTime() + 1).toISOString()
    transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO verifications (id, question_id, input_hash, status, outcome, mode, provider, model, confidence,
             explanation, suggested_answer, findings_json, time_sensitive, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          v.questionId,
          v.inputHash,
          v.status,
          v.outcome,
          v.mode,
          v.provider,
          v.model,
          v.confidence,
          v.explanation,
          v.suggestedAnswer,
          JSON.stringify(v.findings),
          v.timeSensitive ? 1 : 0,
          createdAt
        )
      const stmt = this.db.prepare(
        `INSERT INTO verification_sources (id, verification_id, position, kind, title, reference, excerpt)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      v.sources.forEach((s, i) => stmt.run(randomUUID(), id, i, s.kind, s.title, s.reference, s.excerpt))
    })
    return this.listVerifications(v.questionId).find((x) => x.id === id)!
  }

  latestVerification(questionId: Id): Verification | null {
    return this.listVerifications(questionId, 1)[0] ?? null
  }

  listVerifications(questionId: Id, limit = 50): Verification[] {
    const rows = this.all(
      'SELECT * FROM verifications WHERE question_id = ? ORDER BY created_at DESC LIMIT ?',
      questionId,
      limit
    )
    return rows.map((r) => ({
      id: String(r.id),
      questionId: String(r.question_id),
      inputHash: String(r.input_hash),
      status: String(r.status) as Verification['status'],
      outcome: String(r.outcome) as Verification['outcome'],
      mode: String(r.mode) as Verification['mode'],
      provider: String(r.provider),
      model: String(r.model),
      confidence: r.confidence === null || r.confidence === undefined ? null : Number(r.confidence),
      explanation: String(r.explanation),
      suggestedAnswer: String(r.suggested_answer),
      findings: parseJson<Finding[]>(r.findings_json, []),
      timeSensitive: Number(r.time_sensitive) === 1,
      sources: this.all(
        'SELECT kind, title, reference, excerpt FROM verification_sources WHERE verification_id = ? ORDER BY position',
        String(r.id)
      ).map((s) => ({
        kind: String(s.kind) as VerificationSource['kind'],
        title: String(s.title),
        reference: String(s.reference),
        excerpt: String(s.excerpt)
      })),
      createdAt: String(r.created_at)
    }))
  }
}
