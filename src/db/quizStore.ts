import type { Id, QuestionKind } from '../core/model'
import type { QuizItemRecord, QuizSessionRecord, QuizStore } from '../core/quiz/service'
import { SPACED_INTERVAL_DAYS, type QuizOutcome, type QuizProgress, type QuizScoring, type QuizSession, type QuizSource, type StudyDay } from '../core/quiz/types'
import type { VerificationState } from '../core/verification/types'
import { transaction, type Db } from './database'

type Row = Record<string, unknown>
const json = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === 'string' ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}

/** Domanda con una risposta indicata dalla fonte: l'unica che si può correggere in un quiz. */
const HAS_ANSWER = `((q.kind = 'open' AND TRIM(q.original_answer_text) <> '')
  OR (q.kind = 'multiple_choice' AND EXISTS (SELECT 1 FROM question_options o WHERE o.question_id = q.id AND o.is_original_correct = 1)))`
/** Esito dell'ultima risposta data dopo l'eventuale azzeramento (le domande saltate non contano). */
const LAST_OUTCOME = `(SELECT i.outcome FROM quiz_items i WHERE i.question_id = q.id AND i.outcome IN ('correct', 'wrong')
  AND i.answered_at > COALESCE((SELECT r.reset_at FROM question_progress_resets r WHERE r.question_id = q.id), '')
  ORDER BY i.answered_at DESC LIMIT 1)`
/** Dopo l'eventuale azzeramento. */
const AFTER_RESET = `i.answered_at > COALESCE((SELECT r.reset_at FROM question_progress_resets r WHERE r.question_id = q.id), '')`
/** Risposte giuste consecutive più recenti (dopo l'ultima sbagliata). */
const STREAK = `(SELECT COUNT(*) FROM quiz_items i WHERE i.question_id = q.id AND i.outcome = 'correct' AND ${AFTER_RESET}
  AND i.answered_at > COALESCE((SELECT MAX(j.answered_at) FROM quiz_items j WHERE j.question_id = q.id AND j.outcome = 'wrong'), ''))`
const LAST_ANSWERED = `(SELECT MAX(i.answered_at) FROM quiz_items i WHERE i.question_id = q.id AND i.outcome IN ('correct', 'wrong') AND ${AFTER_RESET})`
/** Da ripassare oggi: sbagliata l'ultima volta, oppure giusta ma con l'intervallo di ripasso scaduto. */
const DUE = `(${LAST_OUTCOME} = 'wrong' OR (${LAST_OUTCOME} = 'correct' AND julianday('now') - julianday(${LAST_ANSWERED}) >=
  CASE ${STREAK} ${SPACED_INTERVAL_DAYS.map((d, i) => `WHEN ${i + 1} THEN ${d}`).join(' ')} ELSE ${SPACED_INTERVAL_DAYS[SPACED_INTERVAL_DAYS.length - 1]} END - 0.02))`
const MARKED = `EXISTS (SELECT 1 FROM question_marks m WHERE m.question_id = q.id)`

/** Filtro su parole chiave: ogni parola deve comparire nel testo (senza distinguere maiuscole). */
export function keywordTerms(keyword: string): string[] {
  return keyword
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
}

export interface QuestionQuery {
  paniereIds: Id[]
  kinds: QuestionKind[]
  source: QuizSource
  keyword?: string
}

function sessionExtras(settings: unknown): { timeLimitMinutes: number; scoring: QuizScoring | null; flashcards: boolean } {
  const v = json<{ timeLimitMinutes?: unknown; scoring?: QuizScoring; flashcards?: unknown }>(settings, {})
  const t = Number(v.timeLimitMinutes)
  return {
    timeLimitMinutes: Number.isFinite(t) && t > 0 ? t : 0,
    scoring: v.scoring && typeof v.scoring === 'object' ? v.scoring : null,
    flashcards: v.flashcards === true
  }
}

export class SqliteQuizStore implements QuizStore {
  constructor(private readonly db: Db) {}

  private all(sql: string, ...p: Array<string | number | null>): Row[] {
    return this.db.prepare(sql).all(...p) as Row[]
  }

  private where(f: QuestionQuery): { sql: string; params: string[] } {
    const where = [HAS_ANSWER, `q.kind IN (${f.kinds.map(() => '?').join(', ')})`]
    const params: string[] = [...f.kinds]
    if (f.paniereIds.length) {
      where.push(`q.paniere_id IN (${f.paniereIds.map(() => '?').join(', ')})`)
      params.push(...f.paniereIds)
    }
    if (f.source === 'due') where.push(DUE)
    if (f.source === 'wrong') where.push(`${LAST_OUTCOME} = 'wrong'`)
    if (f.source === 'unseen') where.push(`${LAST_OUTCOME} IS NULL`)
    if (f.source === 'review') where.push(`q.verification_status = 'review'`)
    if (f.source === 'marked') where.push(MARKED)
    for (const t of keywordTerms(f.keyword ?? '')) {
      where.push(`LOWER(q.text) LIKE ? ESCAPE '\\'`)
      params.push(t)
    }
    return { sql: where.join(' AND '), params }
  }

  eligibleQuestionIds(f: QuestionQuery): Id[] {
    const w = this.where(f)
    return this.all(`SELECT q.id FROM questions q WHERE ${w.sql} ORDER BY q.created_at, q.id`, ...w.params).map((r) => String(r.id))
  }

  /** Per la lettura: ordine del paniere e posizione, con preferita ed esito più recente. */
  studyRows(f: QuestionQuery, limit: number): Array<{ id: Id; paniereName: string; marked: boolean; lastOutcome: 'correct' | 'wrong' | null }> {
    const w = this.where(f)
    return this.all(
      `SELECT q.id, p.name pname, ${MARKED} marked, ${LAST_OUTCOME} lo FROM questions q JOIN panieri p ON p.id = q.paniere_id
       WHERE ${w.sql} ORDER BY p.name, q.created_at, q.id LIMIT ?`,
      ...w.params,
      limit
    ).map((r) => ({
      id: String(r.id),
      paniereName: String(r.pname),
      marked: Number(r.marked) === 1,
      lastOutcome: r.lo ? (String(r.lo) as 'correct' | 'wrong') : null
    }))
  }

  setMarked(questionId: Id, marked: boolean, at: string): void {
    if (marked) this.db.prepare('INSERT OR IGNORE INTO question_marks (question_id, created_at) VALUES (?, ?)').run(questionId, at)
    else this.db.prepare('DELETE FROM question_marks WHERE question_id = ?').run(questionId)
  }

  markedAmong(ids: Id[]): Set<Id> {
    const out = new Set<Id>()
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500)
      for (const r of this.all(`SELECT question_id FROM question_marks WHERE question_id IN (${chunk.map(() => '?').join(', ')})`, ...chunk)) out.add(String(r.question_id))
    }
    return out
  }

  notesAmong(ids: Id[]): Map<Id, string> {
    const out = new Map<Id, string>()
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500)
      if (!chunk.length) continue
      for (const r of this.all(`SELECT question_id, text FROM question_notes WHERE question_id IN (${chunk.map(() => '?').join(', ')})`, ...chunk)) {
        out.set(String(r.question_id), String(r.text))
      }
    }
    return out
  }

  /** Azzera progressi e/o preferite per i panieri indicati (tutti se vuoto). Restituisce le domande coinvolte. */
  resetProgress(paniereIds: Id[], what: { progress: boolean; marks: boolean }, at: string): number {
    const inP = paniereIds.length ? ` WHERE paniere_id IN (${paniereIds.map(() => '?').join(', ')})` : ''
    const ids = this.all(`SELECT id FROM questions${inP}`, ...paniereIds).map((r) => String(r.id))
    transaction(this.db, () => {
      const up = this.db.prepare(
        'INSERT INTO question_progress_resets (question_id, reset_at) VALUES (?, ?) ON CONFLICT(question_id) DO UPDATE SET reset_at = excluded.reset_at'
      )
      const del = this.db.prepare('DELETE FROM question_marks WHERE question_id = ?')
      for (const id of ids) {
        if (what.progress) up.run(id, at)
        if (what.marks) del.run(id)
      }
    })
    return ids.length
  }

  insertSession(s: QuizSessionRecord, items: QuizItemRecord[]): void {
    transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO quiz_sessions (id, kind, feedback, title, settings_json, total, created_at, finished_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
        )
        .run(s.id, s.kind, s.feedback, s.title, JSON.stringify(s.settings), s.total, s.createdAt)
      const stmt = this.db.prepare(
        `INSERT INTO quiz_items (id, session_id, question_id, paniere_id, position, kind, question_text, options_json,
           expected_json, reference_answer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const i of items) {
        stmt.run(i.id, s.id, i.questionId, i.paniereId, i.position, i.kind, i.questionText, JSON.stringify(i.options), JSON.stringify(i.expected), i.referenceAnswer)
      }
    })
  }

  getSession(id: Id): QuizSessionRecord | null {
    const r = this.db.prepare('SELECT * FROM quiz_sessions WHERE id = ?').get(id) as Row | undefined
    if (!r) return null
    return {
      id: String(r.id),
      kind: String(r.kind) as QuizSessionRecord['kind'],
      feedback: String(r.feedback) as QuizSessionRecord['feedback'],
      title: String(r.title),
      settings: json(r.settings_json, {}),
      total: Number(r.total),
      createdAt: String(r.created_at),
      finishedAt: r.finished_at ? String(r.finished_at) : null
    }
  }

  listItems(sessionId: Id): QuizItemRecord[] {
    return this.all('SELECT * FROM quiz_items WHERE session_id = ? ORDER BY position', sessionId).map((r) => ({
      id: String(r.id),
      sessionId: String(r.session_id),
      questionId: r.question_id ? String(r.question_id) : null,
      paniereId: r.paniere_id ? String(r.paniere_id) : null,
      position: Number(r.position),
      kind: String(r.kind) as QuestionKind,
      questionText: String(r.question_text),
      options: json(r.options_json, []),
      expected: json(r.expected_json, []),
      referenceAnswer: String(r.reference_answer),
      selected: r.selected_json ? json<string[]>(r.selected_json, []) : null,
      openAnswer: r.open_answer === null || r.open_answer === undefined ? null : String(r.open_answer),
      outcome: r.outcome ? (String(r.outcome) as QuizOutcome) : null,
      answeredAt: r.answered_at ? String(r.answered_at) : null
    }))
  }

  saveAnswer(itemId: Id, a: { selected: string[] | null; openAnswer: string | null; outcome: QuizOutcome; answeredAt: string }): void {
    this.db
      .prepare('UPDATE quiz_items SET selected_json = ?, open_answer = ?, outcome = ?, answered_at = ? WHERE id = ? AND outcome IS NULL')
      .run(a.selected ? JSON.stringify(a.selected) : null, a.openAnswer, a.outcome, a.answeredAt, itemId)
  }

  finish(sessionId: Id, at: string): void {
    this.db.prepare('UPDATE quiz_sessions SET finished_at = ? WHERE id = ? AND finished_at IS NULL').run(at, sessionId)
  }

  listSessions(limit: number): QuizSession[] {
    return this.all(
      `SELECT s.*,
         (SELECT COUNT(*) FROM quiz_items i WHERE i.session_id = s.id AND i.outcome IS NOT NULL) answered,
         (SELECT COUNT(*) FROM quiz_items i WHERE i.session_id = s.id AND i.outcome = 'correct') correct,
         (SELECT COUNT(*) FROM quiz_items i WHERE i.session_id = s.id AND i.outcome = 'wrong') wrong,
         (SELECT COUNT(*) FROM quiz_items i WHERE i.session_id = s.id AND i.outcome = 'skipped') skipped
       FROM quiz_sessions s ORDER BY s.created_at DESC LIMIT ?`,
      limit
    ).map((r) => ({
      id: String(r.id),
      kind: String(r.kind) as QuizSession['kind'],
      feedback: String(r.feedback) as QuizSession['feedback'],
      title: String(r.title),
      total: Number(r.total),
      createdAt: String(r.created_at),
      finishedAt: r.finished_at ? String(r.finished_at) : null,
      answered: Number(r.answered),
      correct: Number(r.correct),
      wrong: Number(r.wrong),
      skipped: Number(r.skipped),
      ...sessionExtras(r.settings_json)
    }))
  }

  deleteSession(id: Id): boolean {
    return Number(this.db.prepare('DELETE FROM quiz_sessions WHERE id = ?').run(id).changes) > 0
  }

  deleteAll(): number {
    return Number(this.db.prepare('DELETE FROM quiz_sessions').run().changes)
  }

  questionStates(ids: Id[]): Map<Id, VerificationState> {
    const out = new Map<Id, VerificationState>()
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500)
      for (const r of this.all(`SELECT id, verification_status FROM questions WHERE id IN (${chunk.map(() => '?').join(', ')})`, ...chunk)) {
        out.set(String(r.id), String(r.verification_status) as VerificationState)
      }
    }
    return out
  }

  progress(): QuizProgress {
    const rows = this.all(
      `WITH e AS (
         SELECT q.id, q.paniere_id, q.verification_status vs, ${LAST_OUTCOME} lo, ${MARKED} mk FROM questions q WHERE ${HAS_ANSWER}
       )
       SELECT p.id pid, p.name pname, s.name sname,
         COUNT(e.id) eligible,
         SUM(CASE WHEN e.lo IS NOT NULL THEN 1 ELSE 0 END) seen,
         SUM(CASE WHEN e.lo = 'correct' THEN 1 ELSE 0 END) lc,
         SUM(CASE WHEN e.lo = 'wrong' THEN 1 ELSE 0 END) lw,
         SUM(CASE WHEN e.vs = 'review' THEN 1 ELSE 0 END) rv,
         SUM(e.mk) mk
       FROM e JOIN panieri p ON p.id = e.paniere_id LEFT JOIN subjects s ON s.id = p.subject_id
       GROUP BY p.id ORDER BY s.name IS NULL, s.name, p.name`
    )
    const byPaniere = rows.map((r) => ({
      paniereId: String(r.pid),
      paniereName: String(r.pname),
      subjectName: r.sname == null ? '' : String(r.sname),
      eligible: Number(r.eligible),
      seen: Number(r.seen),
      lastCorrect: Number(r.lc),
      lastWrong: Number(r.lw)
    }))
    const sum = (k: 'eligible' | 'seen' | 'lastCorrect' | 'lastWrong') => byPaniere.reduce((a, r) => a + r[k], 0)
    const totals = this.db
      .prepare(`SELECT (SELECT COUNT(*) FROM quiz_sessions) s, (SELECT COUNT(*) FROM quiz_items WHERE outcome IN ('correct', 'wrong')) a`)
      .get() as Row
    return {
      eligible: sum('eligible'),
      seen: sum('seen'),
      lastCorrect: sum('lastCorrect'),
      lastWrong: sum('lastWrong'),
      reviewFlagged: rows.reduce((a, r) => a + Number(r.rv), 0),
      marked: rows.reduce((a, r) => a + Number(r.mk), 0),
      sessions: Number(totals.s),
      answeredTotal: Number(totals.a),
      byPaniere
    }
  }

  studyDays(fromDay: string): StudyDay[] {
    return this.all(
      `SELECT date(answered_at, 'localtime') AS d,
              SUM(CASE WHEN outcome = 'correct' THEN 1 ELSE 0 END) AS c,
              SUM(CASE WHEN outcome = 'wrong' THEN 1 ELSE 0 END) AS w
       FROM quiz_items WHERE outcome IN ('correct', 'wrong') AND answered_at IS NOT NULL
       GROUP BY d HAVING d >= ? ORDER BY d`,
      fromDay
    ).map((r) => ({ day: String(r.d), correct: Number(r.c), wrong: Number(r.w) }))
  }
}
