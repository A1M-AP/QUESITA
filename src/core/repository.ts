/**
 * Porta di persistenza. L'app desktop usa l'adattatore SQLite (src/db);
 * una futura versione SaaS potrà fornire un altro adattatore senza toccare il dominio.
 */
import type {
  AgendaEvent,
  Course,
  DashboardSummary,
  DeleteImpact,
  Exam,
  Id,
  Paniere,
  PaniereWithPath,
  Question,
  QuestionListItem,
  Subject
} from './model'
import type { z } from 'zod'
import type {
  agendaEventInput,
  courseInput,
  examInput,
  paniereInput,
  questionFilter,
  subjectInput,
  ValidQuestionInput
} from './model'

export type ValidCourse = z.output<typeof courseInput>
export type ValidSubject = z.output<typeof subjectInput>
export type ValidExam = z.output<typeof examInput>
export type ValidPaniere = z.output<typeof paniereInput>
export type ValidAgendaEvent = z.output<typeof agendaEventInput>
export type ValidQuestionFilter = z.output<typeof questionFilter>

/** Provenienza di una domanda importata da file. */
export interface QuestionProvenance {
  origin: 'csv' | 'pdf'
  batchId: Id
  ref: string
  confidence: number
  extractedAnswer: string
  /** Segnalazioni dell'importazione ancora valide alla conferma (es. risposta incerta nel documento). */
  flags?: Array<{ code: string; message: string; option?: number }>
}

export interface QuesitaRepository {
  listCourses(): Course[]
  getCourse(id: Id): Course | null
  createCourse(input: ValidCourse): Course
  updateCourse(id: Id, input: ValidCourse): Course | null
  deleteCourse(id: Id): boolean
  courseDeleteImpact(id: Id): DeleteImpact

  listSubjects(courseId: Id): Subject[]
  getSubject(id: Id): Subject | null
  createSubject(input: ValidSubject): Subject
  updateSubject(id: Id, input: ValidSubject): Subject | null
  deleteSubject(id: Id): boolean
  subjectDeleteImpact(id: Id): DeleteImpact

  listExams(subjectId: Id): Exam[]
  createExam(input: ValidExam): Exam
  updateExam(id: Id, input: ValidExam): Exam | null
  deleteExam(id: Id): boolean

  listPanieri(subjectId: Id): PaniereWithPath[]
  listCoursePanieri(courseId: Id): PaniereWithPath[]
  listAllPanieri(): PaniereWithPath[]
  getPaniere(id: Id): Paniere | null
  createPaniere(input: ValidPaniere): Paniere
  updatePaniere(id: Id, input: ValidPaniere): Paniere | null
  deletePaniere(id: Id): boolean
  paniereDeleteImpact(id: Id): DeleteImpact

  listQuestions(filter: ValidQuestionFilter): QuestionListItem[]
  getQuestion(id: Id): Question | null
  createQuestion(input: ValidQuestionInput, provenance?: QuestionProvenance): Question
  /** Inserimento senza transazione propria, da usare dentro una transazione esterna. */
  insertQuestion(input: ValidQuestionInput, provenance: QuestionProvenance): Id
  updateQuestion(id: Id, input: ValidQuestionInput): Question | null
  deleteQuestion(id: Id): boolean

  listAgenda(from: string | null, to: string | null): AgendaEvent[]
  getAgendaEvent(id: Id): AgendaEvent | null
  createAgendaEvent(input: ValidAgendaEvent): AgendaEvent
  updateAgendaEvent(id: Id, input: ValidAgendaEvent): AgendaEvent | null
  deleteAgendaEvent(id: Id): boolean

  dashboard(today: string): DashboardSummary
}
