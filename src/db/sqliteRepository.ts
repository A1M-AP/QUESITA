/**
 * Adattatore SQLite della porta QuesitaRepository.
 */
import type { VerificationState } from '../core/verification/types'
import { randomUUID } from 'node:crypto'
import type {
  Course,
  DashboardSummary,
  DeleteImpact,
  Exam,
  Id,
  AgendaEvent,
  AgendaKind,
  Recurrence,
  Paniere,
  PaniereWithPath,
  Question,
  QuestionKind,
  QuestionListItem,
  QuestionOption,
  QuestionOrigin,
  Subject,
  ValidQuestionInput
} from '../core/model'
import type { QuestionProvenance } from '../core/repository'
import type {
  QuesitaRepository,
  ValidCourse,
  ValidExam,
  ValidAgendaEvent,
  ValidPaniere,
  ValidQuestionFilter,
  ValidSubject
} from '../core/repository'
import { transaction, type Db } from './database'

type Row = Record<string, unknown>

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v))
const num = (v: unknown): number => Number(v ?? 0)

const toCourse = (r: Row): Course => ({
  id: str(r.id),
  name: str(r.name),
  description: str(r.description),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at)
})

const toSubject = (r: Row): Subject => ({
  id: str(r.id),
  courseId: str(r.course_id),
  name: str(r.name),
  description: str(r.description),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at)
})

const toExam = (r: Row): Exam => ({
  id: str(r.id),
  subjectId: str(r.subject_id),
  name: str(r.name),
  date: r.exam_date === null || r.exam_date === undefined ? null : str(r.exam_date),
  notes: str(r.notes),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at)
})

const nullable = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v))

const toPaniere = (r: Row): Paniere => ({
  id: str(r.id),
  courseId: nullable(r.course_id),
  subjectId: nullable(r.subject_id),
  name: str(r.name),
  description: str(r.description),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at)
})

const toPaniereWithPath = (r: Row): PaniereWithPath => ({
  ...toPaniere(r),
  questionCount: num(r.question_count),
  subjectName: str(r.subject_name),
  courseName: str(r.course_name)
})

const toAgendaEvent = (r: Row): AgendaEvent => ({
  id: str(r.id),
  title: str(r.title),
  kind: str(r.kind) as AgendaKind,
  date: str(r.event_date),
  startTime: nullable(r.start_time),
  endTime: nullable(r.end_time),
  location: str(r.location),
  notes: str(r.notes),
  subjectId: nullable(r.subject_id),
  recurrence: (str(r.recurrence) || 'none') as Recurrence,
  recurrenceUntil: nullable(r.recurrence_until),
  reminderMinutes: r.reminder_minutes == null ? null : num(r.reminder_minutes),
  seriesDate: str(r.event_date),
  createdAt: str(r.created_at),
  updatedAt: str(r.updated_at)
})

/** Paniere con conteggio e percorso; il corso è quello del paniere (anche se senza materia). */
const PANIERE_WITH_PATH = `
  SELECT p.*, s.name AS subject_name, c.name AS course_name,
         (SELECT COUNT(*) FROM questions q WHERE q.paniere_id = p.id) AS question_count
  FROM panieri p
  LEFT JOIN subjects s ON s.id = p.subject_id
  LEFT JOIN courses c ON c.id = p.course_id`

const toOption = (r: Row): QuestionOption => ({
  id: str(r.id),
  questionId: str(r.question_id),
  position: num(r.position),
  text: str(r.text),
  isOriginalCorrect: num(r.is_original_correct) === 1
})

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

export class SqliteRepository implements QuesitaRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => string = () => new Date().toISOString(),
    private readonly newId: () => Id = randomUUID
  ) {}

  private all(sql: string, ...params: Array<string | number | null>): Row[] {
    return this.db.prepare(sql).all(...params) as Row[]
  }

  private one(sql: string, ...params: Array<string | number | null>): Row | null {
    return (this.db.prepare(sql).get(...params) as Row | undefined) ?? null
  }

  private run(sql: string, ...params: Array<string | number | null>): number {
    return Number(this.db.prepare(sql).run(...params).changes)
  }

  private count(sql: string, ...params: Array<string | number | null>): number {
    return num(this.one(sql, ...params)?.n)
  }

  // ----- Corsi --------------------------------------------------------------

  listCourses(): Course[] {
    return this.all('SELECT * FROM courses ORDER BY name COLLATE NOCASE').map(toCourse)
  }

  getCourse(id: Id): Course | null {
    const r = this.one('SELECT * FROM courses WHERE id = ?', id)
    return r ? toCourse(r) : null
  }

  createCourse(input: ValidCourse): Course {
    const id = this.newId()
    const now = this.now()
    this.run(
      'INSERT INTO courses (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      id,
      input.name,
      input.description,
      now,
      now
    )
    return this.getCourse(id)!
  }

  updateCourse(id: Id, input: ValidCourse): Course | null {
    const changed = this.run(
      'UPDATE courses SET name = ?, description = ?, updated_at = ? WHERE id = ?',
      input.name,
      input.description,
      this.now(),
      id
    )
    return changed ? this.getCourse(id) : null
  }

  deleteCourse(id: Id): boolean {
    return this.run('DELETE FROM courses WHERE id = ?', id) > 0
  }

  courseDeleteImpact(id: Id): DeleteImpact {
    return {
      lessons: this.count('SELECT COUNT(*) n FROM lessons l JOIN subjects s ON s.id = l.subject_id WHERE s.course_id = ?', id),
      subjects: this.count('SELECT COUNT(*) n FROM subjects WHERE course_id = ?', id),
      exams: this.count(
        'SELECT COUNT(*) n FROM exams e JOIN subjects s ON s.id = e.subject_id WHERE s.course_id = ?',
        id
      ),
      panieri: this.count(
        'SELECT COUNT(*) n FROM panieri p WHERE p.course_id = ?',
        id
      ),
      questions: this.count(
        `SELECT COUNT(*) n FROM questions q JOIN panieri p ON p.id = q.paniere_id
         JOIN subjects s ON s.id = p.subject_id WHERE s.course_id = ?`,
        id
      )
    }
  }

  // ----- Materie ------------------------------------------------------------

  listSubjects(courseId: Id): Subject[] {
    return this.all('SELECT * FROM subjects WHERE course_id = ? ORDER BY name COLLATE NOCASE', courseId).map(
      toSubject
    )
  }

  getSubject(id: Id): Subject | null {
    const r = this.one('SELECT * FROM subjects WHERE id = ?', id)
    return r ? toSubject(r) : null
  }

  createSubject(input: ValidSubject): Subject {
    const id = this.newId()
    const now = this.now()
    this.run(
      'INSERT INTO subjects (id, course_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      id,
      input.courseId,
      input.name,
      input.description,
      now,
      now
    )
    return this.getSubject(id)!
  }

  updateSubject(id: Id, input: ValidSubject): Subject | null {
    return transaction(this.db, () => {
      const changed = this.run(
        'UPDATE subjects SET course_id = ?, name = ?, description = ?, updated_at = ? WHERE id = ?',
        input.courseId,
        input.name,
        input.description,
        this.now(),
        id
      )
      // I panieri della materia seguono la materia nel nuovo corso.
      if (changed) this.run('UPDATE panieri SET course_id = ? WHERE subject_id = ?', input.courseId, id)
      return changed ? this.getSubject(id) : null
    })
  }

  deleteSubject(id: Id): boolean {
    return this.run('DELETE FROM subjects WHERE id = ?', id) > 0
  }

  subjectDeleteImpact(id: Id): DeleteImpact {
    return {
      lessons: this.count('SELECT COUNT(*) n FROM lessons WHERE subject_id = ?', id),
      subjects: 0,
      exams: this.count('SELECT COUNT(*) n FROM exams WHERE subject_id = ?', id),
      panieri: this.count('SELECT COUNT(*) n FROM panieri WHERE subject_id = ?', id),
      questions: this.count(
        'SELECT COUNT(*) n FROM questions q JOIN panieri p ON p.id = q.paniere_id WHERE p.subject_id = ?',
        id
      )
    }
  }

  // ----- Esami --------------------------------------------------------------

  listExams(subjectId: Id): Exam[] {
    return this.all(
      `SELECT * FROM exams WHERE subject_id = ?
       ORDER BY exam_date IS NULL, exam_date, name COLLATE NOCASE`,
      subjectId
    ).map(toExam)
  }

  private getExam(id: Id): Exam | null {
    const r = this.one('SELECT * FROM exams WHERE id = ?', id)
    return r ? toExam(r) : null
  }

  createExam(input: ValidExam): Exam {
    const id = this.newId()
    const now = this.now()
    this.run(
      `INSERT INTO exams (id, subject_id, name, exam_date, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.subjectId,
      input.name,
      input.date,
      input.notes,
      now,
      now
    )
    return this.getExam(id)!
  }

  updateExam(id: Id, input: ValidExam): Exam | null {
    const changed = this.run(
      'UPDATE exams SET subject_id = ?, name = ?, exam_date = ?, notes = ?, updated_at = ? WHERE id = ?',
      input.subjectId,
      input.name,
      input.date,
      input.notes,
      this.now(),
      id
    )
    return changed ? this.getExam(id) : null
  }

  deleteExam(id: Id): boolean {
    return this.run('DELETE FROM exams WHERE id = ?', id) > 0
  }

  // ----- Panieri ------------------------------------------------------------

  listPanieri(subjectId: Id): PaniereWithPath[] {
    return this.all(`${PANIERE_WITH_PATH} WHERE p.subject_id = ? ORDER BY p.name COLLATE NOCASE`, subjectId).map(toPaniereWithPath)
  }

  listCoursePanieri(courseId: Id): PaniereWithPath[] {
    return this.all(
      `${PANIERE_WITH_PATH} WHERE p.course_id = ? ORDER BY s.name IS NOT NULL, s.name COLLATE NOCASE, p.name COLLATE NOCASE`,
      courseId
    ).map(toPaniereWithPath)
  }

  listAllPanieri(): PaniereWithPath[] {
    return this.all(
      `${PANIERE_WITH_PATH} ORDER BY c.name IS NULL DESC, c.name COLLATE NOCASE, s.name COLLATE NOCASE, p.name COLLATE NOCASE`
    ).map(toPaniereWithPath)
  }

  getPaniere(id: Id): Paniere | null {
    const r = this.one('SELECT * FROM panieri WHERE id = ?', id)
    return r ? toPaniere(r) : null
  }

  createPaniere(input: ValidPaniere): Paniere {
    const id = this.newId()
    const now = this.now()
    this.run(
      'INSERT INTO panieri (id, course_id, subject_id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      id,
      input.courseId,
      input.subjectId,
      input.name,
      input.description,
      now,
      now
    )
    return this.getPaniere(id)!
  }

  updatePaniere(id: Id, input: ValidPaniere): Paniere | null {
    const changed = this.run(
      'UPDATE panieri SET course_id = ?, subject_id = ?, name = ?, description = ?, updated_at = ? WHERE id = ?',
      input.courseId,
      input.subjectId,
      input.name,
      input.description,
      this.now(),
      id
    )
    return changed ? this.getPaniere(id) : null
  }

  deletePaniere(id: Id): boolean {
    return this.run('DELETE FROM panieri WHERE id = ?', id) > 0
  }

  paniereDeleteImpact(id: Id): DeleteImpact {
    return {
      lessons: 0,
      subjects: 0,
      exams: 0,
      panieri: 0,
      questions: this.count('SELECT COUNT(*) n FROM questions WHERE paniere_id = ?', id)
    }
  }

  // ----- Domande ------------------------------------------------------------

  listQuestions(filter: ValidQuestionFilter): QuestionListItem[] {
    const where: string[] = []
    const params: Array<string | number> = []
    if (filter.paniereId) {
      where.push('q.paniere_id = ?')
      params.push(filter.paniereId)
    }
    if (filter.subjectId) {
      where.push('p.subject_id = ?')
      params.push(filter.subjectId)
    }
    if (filter.courseId) {
      where.push('p.course_id = ?')
      params.push(filter.courseId)
    }
    if (filter.kind) {
      where.push('q.kind = ?')
      params.push(filter.kind)
    }
    if (filter.verificationState) {
      where.push('q.verification_status = ?')
      params.push(filter.verificationState)
    }
    if (filter.withoutAnswer) {
      where.push(`NOT ((q.kind = 'open' AND TRIM(q.original_answer_text) <> '')
        OR (q.kind = 'multiple_choice' AND EXISTS (SELECT 1 FROM question_options o WHERE o.question_id = q.id AND o.is_original_correct = 1)))`)
    }
    if (filter.search) {
      const like = `%${escapeLike(filter.search)}%`
      where.push(
        `(q.text LIKE ? ESCAPE '\\' OR q.original_answer_text LIKE ? ESCAPE '\\' OR EXISTS (
          SELECT 1 FROM question_options o WHERE o.question_id = q.id AND o.text LIKE ? ESCAPE '\\'))`
      )
      params.push(like, like, like)
    }
    const sql = `
      SELECT q.id, q.paniere_id, q.kind, q.origin, q.text, q.original_answer_text, q.updated_at, q.verification_status,
             p.name AS paniere_name, s.name AS subject_name, c.name AS course_name,
             (SELECT COUNT(*) FROM question_options o WHERE o.question_id = q.id) AS option_count,
             (SELECT COUNT(*) FROM question_options o WHERE o.question_id = q.id AND o.is_original_correct = 1)
               AS correct_count
      FROM questions q
      JOIN panieri p ON p.id = q.paniere_id
      LEFT JOIN subjects s ON s.id = p.subject_id
      LEFT JOIN courses c ON c.id = p.course_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${filter.withoutAnswer || filter.verificationState === 'review' ? 'q.created_at, q.id' : 'q.updated_at DESC'}
      LIMIT ?`
    return this.all(sql, ...params, filter.limit).map((r) => ({
      id: str(r.id),
      paniereId: str(r.paniere_id),
      paniereName: str(r.paniere_name),
      subjectName: str(r.subject_name),
      courseName: str(r.course_name),
      kind: str(r.kind) as QuestionKind,
      origin: str(r.origin) as QuestionOrigin,
      text: str(r.text),
      optionCount: num(r.option_count),
      hasOriginalAnswer:
        str(r.kind) === 'open' ? str(r.original_answer_text) !== '' : num(r.correct_count) > 0,
      updatedAt: str(r.updated_at),
      verificationState: str(r.verification_status) as VerificationState
    }))
  }

  getQuestion(id: Id): Question | null {
    const r = this.one(
      `SELECT q.*, b.file_name AS batch_file_name FROM questions q
       LEFT JOIN import_batches b ON b.id = q.source_batch_id WHERE q.id = ?`,
      id
    )
    if (!r) return null
    const options = this.all(
      'SELECT * FROM question_options WHERE question_id = ? ORDER BY position',
      id
    ).map(toOption)
    return {
      id: str(r.id),
      paniereId: str(r.paniere_id),
      kind: str(r.kind) as QuestionKind,
      text: str(r.text),
      originalAnswerText: str(r.original_answer_text),
      notes: str(r.notes),
      origin: str(r.origin) as QuestionOrigin,
      options,
      importInfo:
        str(r.origin) === 'manual'
          ? null
          : {
              batchId: r.source_batch_id ? str(r.source_batch_id) : null,
              fileName: str(r.batch_file_name),
              ref: str(r.source_ref),
              confidence: r.import_confidence === null || r.import_confidence === undefined ? null : Number(r.import_confidence),
              extractedAnswer: str(r.extracted_answer)
            },
      verificationState: str(r.verification_status) as VerificationState,
      createdAt: str(r.created_at),
      updatedAt: str(r.updated_at)
    }
  }

  private writeOptions(questionId: Id, input: ValidQuestionInput): void {
    this.run('DELETE FROM question_options WHERE question_id = ?', questionId)
    input.options.forEach((o, position) => {
      this.run(
        `INSERT INTO question_options (id, question_id, position, text, is_original_correct)
         VALUES (?, ?, ?, ?, ?)`,
        this.newId(),
        questionId,
        position,
        o.text,
        o.isOriginalCorrect ? 1 : 0
      )
    })
  }

  createQuestion(input: ValidQuestionInput, provenance?: QuestionProvenance): Question {
    const id = this.insertQuestion(input, provenance)
    return this.getQuestion(id)!
  }

  /** Inserisce senza aprire una transazione propria (usato anche dentro l'importazione). */
  insertQuestion(input: ValidQuestionInput, provenance?: QuestionProvenance): Id {
    const id = this.newId()
    const now = this.now()
    const write = () => {
      this.run(
        `INSERT INTO questions (id, paniere_id, kind, text, original_answer_text, notes, origin,
           source_batch_id, source_ref, import_confidence, extracted_answer, import_flags, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        input.paniereId,
        input.kind,
        input.text,
        input.originalAnswerText,
        input.notes,
        provenance?.origin ?? 'manual',
        provenance?.batchId ?? null,
        provenance?.ref ?? '',
        provenance?.confidence ?? null,
        provenance ? provenance.extractedAnswer : null,
        JSON.stringify(provenance?.flags ?? []),
        now,
        now
      )
      this.writeOptions(id, input)
    }
    if (provenance) write()
    else transaction(this.db, write)
    return id
  }

  updateQuestion(id: Id, input: ValidQuestionInput): Question | null {
    const changed = transaction(this.db, () => {
      const n = this.run(
        `UPDATE questions SET paniere_id = ?, kind = ?, text = ?, original_answer_text = ?, notes = ?, updated_at = ?
         WHERE id = ?`,
        input.paniereId,
        input.kind,
        input.text,
        input.originalAnswerText,
        input.notes,
        this.now(),
        id
      )
      if (n > 0) this.writeOptions(id, input)
      return n
    })
    return changed ? this.getQuestion(id) : null
  }

  deleteQuestion(id: Id): boolean {
    return this.run('DELETE FROM questions WHERE id = ?', id) > 0
  }

  // ----- Agenda -------------------------------------------------------------

  /** Impegni che possono cadere nell'intervallo: singoli nel periodo e serie iniziate prima della fine e non ancora concluse. */
  listAgenda(from: string | null, to: string | null): AgendaEvent[] {
    return this.all(
      `SELECT * FROM agenda_events
       WHERE (? IS NULL OR event_date <= ?)
         AND (? IS NULL OR event_date >= ? OR (recurrence <> 'none' AND (recurrence_until IS NULL OR recurrence_until >= ?)))
       ORDER BY event_date, start_time IS NOT NULL, start_time, title COLLATE NOCASE`,
      to,
      to,
      from,
      from,
      from
    ).map(toAgendaEvent)
  }

  getAgendaEvent(id: Id): AgendaEvent | null {
    const r = this.one('SELECT * FROM agenda_events WHERE id = ?', id)
    return r ? toAgendaEvent(r) : null
  }

  createAgendaEvent(input: ValidAgendaEvent): AgendaEvent {
    const id = this.newId()
    const now = this.now()
    this.run(
      `INSERT INTO agenda_events (id, title, kind, event_date, start_time, end_time, location, notes, subject_id,
         recurrence, recurrence_until, reminder_minutes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.title,
      input.kind,
      input.date,
      input.startTime,
      input.endTime,
      input.location,
      input.notes,
      input.subjectId,
      input.recurrence,
      input.recurrence === 'none' ? null : input.recurrenceUntil,
      input.reminderMinutes,
      now,
      now
    )
    return this.getAgendaEvent(id)!
  }

  updateAgendaEvent(id: Id, input: ValidAgendaEvent): AgendaEvent | null {
    const changed = this.run(
      `UPDATE agenda_events SET title = ?, kind = ?, event_date = ?, start_time = ?, end_time = ?, location = ?, notes = ?,
       subject_id = ?, recurrence = ?, recurrence_until = ?, reminder_minutes = ?, updated_at = ? WHERE id = ?`,
      input.title,
      input.kind,
      input.date,
      input.startTime,
      input.endTime,
      input.location,
      input.notes,
      input.subjectId,
      input.recurrence,
      input.recurrence === 'none' ? null : input.recurrenceUntil,
      input.reminderMinutes,
      this.now(),
      id
    )
    return changed ? this.getAgendaEvent(id) : null
  }

  deleteAgendaEvent(id: Id): boolean {
    return this.run('DELETE FROM agenda_events WHERE id = ?', id) > 0
  }

  // ----- Dashboard ----------------------------------------------------------

  dashboard(today: string): DashboardSummary {
    const n = (table: string) => this.count(`SELECT COUNT(*) n FROM ${table}`)
    return {
      counts: {
        courses: n('courses'),
        subjects: n('subjects'),
        panieri: n('panieri'),
        questions: n('questions'),
        exams: n('exams')
      },
      recentPanieri: this.all(
        `SELECT p.*, s.name AS subject_name, c.name AS course_name,
                (SELECT COUNT(*) FROM questions q WHERE q.paniere_id = p.id) AS question_count,
                MAX(p.updated_at, COALESCE((SELECT MAX(q.updated_at) FROM questions q WHERE q.paniere_id = p.id), ''))
                  AS last_activity
         FROM panieri p LEFT JOIN subjects s ON s.id = p.subject_id LEFT JOIN courses c ON c.id = p.course_id
         ORDER BY last_activity DESC LIMIT 6`
      ).map((r) => ({
        ...toPaniere(r),
        subjectName: str(r.subject_name),
        courseName: str(r.course_name),
        questionCount: num(r.question_count)
      })),
      upcomingExams: this.all(
        `SELECT e.*, s.name AS subject_name FROM exams e JOIN subjects s ON s.id = e.subject_id
         WHERE e.exam_date >= ? ORDER BY e.exam_date LIMIT 5`,
        today
      ).map((r) => ({ ...toExam(r), subjectName: str(r.subject_name) }))
    }
  }
}
