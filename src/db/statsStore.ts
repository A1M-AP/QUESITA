/**
 * Statistiche nel tempo, note personali sulle domande e sessioni del timer di studio.
 * Tutti i numeri derivano da risposte e sessioni realmente registrate.
 */
import { randomUUID } from 'node:crypto'
import type { Id } from '../core/model'
import type { Db } from './database'

type Row = Record<string, unknown>

/** Domanda con una risposta indicata dalla fonte (stessa regola dei quiz). */
const HAS_ANSWER = `((q.kind = 'open' AND TRIM(q.original_answer_text) <> '')
  OR (q.kind = 'multiple_choice' AND EXISTS (SELECT 1 FROM question_options o WHERE o.question_id = q.id AND o.is_original_correct = 1)))`
const AFTER_RESET = `i.answered_at > COALESCE((SELECT r.reset_at FROM question_progress_resets r WHERE r.question_id = q.id), '')`
const LAST_OUTCOME = `(SELECT i.outcome FROM quiz_items i WHERE i.question_id = q.id AND i.outcome IN ('correct', 'wrong')
  AND ${AFTER_RESET} ORDER BY i.answered_at DESC LIMIT 1)`
/** Lunedì della settimana (giorno locale). */
const WEEK = `date(i.answered_at, 'localtime', 'weekday 0', '-6 days')`

export interface SubjectWeek {
  /** Lunedì della settimana, AAAA-MM-GG. */
  week: string
  correct: number
  wrong: number
}

export interface SubjectStats {
  /** null = panieri senza materia. */
  subjectId: Id | null
  subjectName: string
  courseName: string
  eligible: number
  seen: number
  lastCorrect: number
  lastWrong: number
  /** Risposte e giuste nel periodo scelto. */
  answers: number
  correct: number
  /** Minuti di studio registrati con il timer nel periodo. */
  minutes: number
  weeks: SubjectWeek[]
}

export interface WrongQuestion {
  questionId: Id
  text: string
  paniereName: string
  subjectName: string
  wrong: number
  correct: number
  lastOutcome: 'correct' | 'wrong' | null
}

export interface TimerEntry {
  id: Id
  subjectId: Id | null
  subjectName: string
  label: string
  startedAt: string
  minutes: number
}

export class SqliteStatsStore {
  constructor(private readonly db: Db) {}

  private all(sql: string, ...params: Array<string | number | null>): Row[] {
    return this.db.prepare(sql).all(...params) as Row[]
  }

  /** Andamento per materia: copertura, ultime risposte, settimane dal giorno `fromDay` e minuti di studio. */
  subjectStats(fromDay: string): SubjectStats[] {
    const base = this.all(
      `WITH e AS (SELECT q.id, q.paniere_id, ${LAST_OUTCOME} lo FROM questions q WHERE ${HAS_ANSWER})
       SELECT p.subject_id sid, s.name sname, c.name cname,
         COUNT(e.id) eligible,
         SUM(CASE WHEN e.lo IS NOT NULL THEN 1 ELSE 0 END) seen,
         SUM(CASE WHEN e.lo = 'correct' THEN 1 ELSE 0 END) lc,
         SUM(CASE WHEN e.lo = 'wrong' THEN 1 ELSE 0 END) lw
       FROM e JOIN panieri p ON p.id = e.paniere_id
       LEFT JOIN subjects s ON s.id = p.subject_id LEFT JOIN courses c ON c.id = s.course_id
       GROUP BY p.subject_id ORDER BY s.name IS NULL, c.name, s.name`
    )
    const weekly = this.all(
      `SELECT p.subject_id sid, ${WEEK} wk,
         SUM(CASE WHEN i.outcome = 'correct' THEN 1 ELSE 0 END) c,
         SUM(CASE WHEN i.outcome = 'wrong' THEN 1 ELSE 0 END) w
       FROM quiz_items i JOIN questions q ON q.id = i.question_id JOIN panieri p ON p.id = q.paniere_id
       WHERE i.outcome IN ('correct', 'wrong') AND i.answered_at IS NOT NULL AND date(i.answered_at, 'localtime') >= ?
       GROUP BY p.subject_id, wk ORDER BY wk`,
      fromDay
    )
    const minutes = this.all(
      `SELECT subject_id sid, SUM(minutes) m FROM study_sessions WHERE date(started_at, 'localtime') >= ? GROUP BY subject_id`,
      fromDay
    )
    const key = (v: unknown) => (v == null ? '' : String(v))
    const weeksBy = new Map<string, SubjectWeek[]>()
    for (const r of weekly) {
      const k = key(r.sid)
      if (!weeksBy.has(k)) weeksBy.set(k, [])
      weeksBy.get(k)!.push({ week: String(r.wk), correct: Number(r.c), wrong: Number(r.w) })
    }
    const minBy = new Map(minutes.map((r) => [key(r.sid), Number(r.m)]))
    const out: SubjectStats[] = base.map((r) => {
      const weeks = weeksBy.get(key(r.sid)) ?? []
      return {
        subjectId: r.sid == null ? null : String(r.sid),
        subjectName: r.sname == null ? '' : String(r.sname),
        courseName: r.cname == null ? '' : String(r.cname),
        eligible: Number(r.eligible),
        seen: Number(r.seen),
        lastCorrect: Number(r.lc),
        lastWrong: Number(r.lw),
        answers: weeks.reduce((a, w) => a + w.correct + w.wrong, 0),
        correct: weeks.reduce((a, w) => a + w.correct, 0),
        minutes: minBy.get(key(r.sid)) ?? 0,
        weeks
      }
    })
    // Materie con solo tempo di studio (nessuna domanda): compaiono comunque.
    const known = new Set(out.map((s) => key(s.subjectId)))
    for (const r of minutes) {
      if (known.has(key(r.sid)) || r.sid == null) continue
      const s = this.db
        .prepare('SELECT s.name sname, c.name cname FROM subjects s JOIN courses c ON c.id = s.course_id WHERE s.id = ?')
        .get(String(r.sid)) as Row | undefined
      if (!s) continue
      out.push({
        subjectId: String(r.sid),
        subjectName: String(s.sname),
        courseName: String(s.cname),
        eligible: 0,
        seen: 0,
        lastCorrect: 0,
        lastWrong: 0,
        answers: 0,
        correct: 0,
        minutes: Number(r.m),
        weeks: []
      })
    }
    return out
  }

  /** Domande sbagliate più volte (dopo l'eventuale azzeramento). */
  mostWrong(limit: number): WrongQuestion[] {
    return this.all(
      `SELECT q.id, q.text, p.name pname, s.name sname,
         SUM(CASE WHEN i.outcome = 'wrong' THEN 1 ELSE 0 END) w,
         SUM(CASE WHEN i.outcome = 'correct' THEN 1 ELSE 0 END) c,
         ${LAST_OUTCOME} lo
       FROM quiz_items i JOIN questions q ON q.id = i.question_id JOIN panieri p ON p.id = q.paniere_id
       LEFT JOIN subjects s ON s.id = p.subject_id
       WHERE i.outcome IN ('correct', 'wrong') AND ${AFTER_RESET}
       GROUP BY q.id HAVING w > 0 ORDER BY w DESC, c ASC, q.text LIMIT ?`,
      limit
    ).map((r) => ({
      questionId: String(r.id),
      text: String(r.text),
      paniereName: String(r.pname),
      subjectName: r.sname == null ? '' : String(r.sname),
      wrong: Number(r.w),
      correct: Number(r.c),
      lastOutcome: r.lo == null ? null : (String(r.lo) as 'correct' | 'wrong')
    }))
  }

  // ----- Note personali --------------------------------------------------------

  getNote(questionId: Id): { text: string; updatedAt: string } | null {
    const r = this.db.prepare('SELECT text, updated_at FROM question_notes WHERE question_id = ?').get(questionId) as Row | undefined
    return r ? { text: String(r.text), updatedAt: String(r.updated_at) } : null
  }

  /** Testo vuoto = nota eliminata. */
  setNote(questionId: Id, text: string, at: string): void {
    if (!text) {
      this.db.prepare('DELETE FROM question_notes WHERE question_id = ?').run(questionId)
      return
    }
    this.db
      .prepare(
        `INSERT INTO question_notes (question_id, text, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(question_id) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`
      )
      .run(questionId, text, at)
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

  // ----- Timer di studio -------------------------------------------------------

  addTimer(e: { subjectId: Id | null; label: string; startedAt: string; minutes: number }): TimerEntry {
    const id = randomUUID()
    this.db
      .prepare('INSERT INTO study_sessions (id, subject_id, label, started_at, minutes) VALUES (?, ?, ?, ?, ?)')
      .run(id, e.subjectId, e.label, e.startedAt, e.minutes)
    return this.listTimer('0000-01-01', 1).find((x) => x.id === id) ?? { id, subjectName: '', ...e }
  }

  listTimer(fromDay: string, limit = 200): TimerEntry[] {
    return this.all(
      `SELECT t.id, t.subject_id, s.name sname, t.label, t.started_at, t.minutes
       FROM study_sessions t LEFT JOIN subjects s ON s.id = t.subject_id
       WHERE date(t.started_at, 'localtime') >= ? ORDER BY t.started_at DESC LIMIT ?`,
      fromDay,
      limit
    ).map((r) => ({
      id: String(r.id),
      subjectId: r.subject_id == null ? null : String(r.subject_id),
      subjectName: r.sname == null ? '' : String(r.sname),
      label: String(r.label),
      startedAt: String(r.started_at),
      minutes: Number(r.minutes)
    }))
  }

  deleteTimer(id: Id): boolean {
    return Number(this.db.prepare('DELETE FROM study_sessions WHERE id = ?').run(id).changes) > 0
  }

  minutesByDay(fromDay: string): Array<{ day: string; minutes: number }> {
    return this.all(
      `SELECT date(started_at, 'localtime') d, SUM(minutes) m FROM study_sessions GROUP BY d HAVING d >= ? ORDER BY d`,
      fromDay
    ).map((r) => ({ day: String(r.d), minutes: Number(r.m) }))
  }

  /** Ricerca in tutto: domande, panieri, corsi, materie, lezioni, esami e impegni. */
  search(term: string, perKind: number): SearchHit[] {
    const words = term
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 6)
      .map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    if (!words.length) return []
    const like = (col: string) => words.map(() => `LOWER(${col}) LIKE ? ESCAPE '\\'`).join(' AND ')
    const hits: SearchHit[] = []
    const run = (kind: SearchHit['kind'], sql: string, col: string) => {
      for (const r of this.all(sql.replace('$WHERE', like(col)), ...words, perKind)) {
        hits.push({ kind, id: String(r.id), title: String(r.title), detail: r.detail == null ? '' : String(r.detail), date: r.d == null ? null : String(r.d) })
      }
    }
    run('course', `SELECT id, name title, '' detail FROM courses WHERE $WHERE ORDER BY name LIMIT ?`, 'name')
    run(
      'subject',
      `SELECT s.id, s.name title, c.name detail FROM subjects s JOIN courses c ON c.id = s.course_id WHERE $WHERE ORDER BY s.name LIMIT ?`,
      's.name'
    )
    run(
      'paniere',
      `SELECT p.id, p.name title, COALESCE(s.name, c.name, 'Paniere libero') detail FROM panieri p
       LEFT JOIN subjects s ON s.id = p.subject_id LEFT JOIN courses c ON c.id = p.course_id WHERE $WHERE ORDER BY p.name LIMIT ?`,
      'p.name'
    )
    run(
      'lesson',
      `SELECT l.id, l.title, s.name detail, s.id d FROM lessons l JOIN subjects s ON s.id = l.subject_id WHERE $WHERE ORDER BY l.title LIMIT ?`,
      'l.title'
    )
    run(
      'exam',
      `SELECT e.id, e.name title, s.name detail, e.exam_date d FROM exams e JOIN subjects s ON s.id = e.subject_id WHERE $WHERE ORDER BY e.exam_date LIMIT ?`,
      'e.name'
    )
    run('event', `SELECT id, title, kind detail, event_date d FROM agenda_events WHERE $WHERE ORDER BY event_date DESC LIMIT ?`, 'title')
    run(
      'question',
      `SELECT q.id, q.text title, p.name detail FROM questions q JOIN panieri p ON p.id = q.paniere_id WHERE $WHERE ORDER BY q.updated_at DESC LIMIT ?`,
      'q.text'
    )
    return hits
  }
}

export interface SearchHit {
  kind: 'course' | 'subject' | 'paniere' | 'lesson' | 'exam' | 'event' | 'question'
  id: Id
  title: string
  detail: string
  /** Data (esami, impegni) oppure, per le lezioni, la materia. */
  date: string | null
}
