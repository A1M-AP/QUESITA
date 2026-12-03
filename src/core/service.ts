/**
 * Casi d'uso dell'applicazione: validano gli input e delegano alla persistenza.
 * L'interfaccia (via IPC) chiama solo questi metodi.
 */
import { addDays, expandAgenda, localToday } from './agenda'
import { ZodError, type ZodType } from 'zod'
import { fromZodError, notFound } from './errors'
import {
  agendaEventInput,
  courseInput,
  examInput,
  paniereInput,
  questionFilter,
  questionInput,
  subjectInput,
  type Id
} from './model'
import type { QuesitaRepository } from './repository'

function parse<T>(schema: ZodType<T>, value: unknown): T {
  try {
    return schema.parse(value)
  } catch (e) {
    if (e instanceof ZodError) throw fromZodError(e)
    throw e
  }
}

function must<T>(value: T | null, what: string): T {
  if (value === null) throw notFound(what)
  return value
}

function checkId(value: unknown): Id {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) {
    throw notFound('Elemento')
  }
  return value
}

export interface ServiceHooks {
  /** Chiamato quando una domanda viene creata o modificata (es. per accodarla alla verifica). */
  onQuestionSaved?(id: Id): void
}

export function createService(
  repo: QuesitaRepository,
  clock: () => Date = () => new Date(),
  hooks: ServiceHooks = {}
) {
  /** Un paniere in una materia sta anche nel corso della materia; senza materia può avere solo il corso o niente. */
  const placePaniere = <T extends { subjectId: Id | null; courseId: Id | null }>(v: T): T => {
    if (v.subjectId) return { ...v, courseId: must(repo.getSubject(v.subjectId), 'Materia').courseId }
    if (v.courseId) must(repo.getCourse(v.courseId), 'Corso')
    return v
  }
  const checkEventSubject = <T extends { subjectId: Id | null }>(v: T): T => {
    if (v.subjectId) must(repo.getSubject(v.subjectId), 'Materia')
    return v
  }
  const optDate = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

  return {
    dashboard: () => repo.dashboard(clock().toISOString().slice(0, 10)),

    listCourses: () => repo.listCourses(),
    getCourse: (id: unknown) => must(repo.getCourse(checkId(id)), 'Corso'),
    createCourse: (input: unknown) => repo.createCourse(parse(courseInput, input)),
    updateCourse: (id: unknown, input: unknown) =>
      must(repo.updateCourse(checkId(id), parse(courseInput, input)), 'Corso'),
    deleteCourse: (id: unknown) => must(repo.deleteCourse(checkId(id)) || null, 'Corso'),
    courseDeleteImpact: (id: unknown) => repo.courseDeleteImpact(checkId(id)),

    listSubjects: (courseId: unknown) => repo.listSubjects(checkId(courseId)),
    getSubject: (id: unknown) => must(repo.getSubject(checkId(id)), 'Materia'),
    createSubject: (input: unknown) => {
      const valid = parse(subjectInput, input)
      must(repo.getCourse(valid.courseId), 'Corso')
      return repo.createSubject(valid)
    },
    updateSubject: (id: unknown, input: unknown) => {
      const valid = parse(subjectInput, input)
      must(repo.getCourse(valid.courseId), 'Corso')
      return must(repo.updateSubject(checkId(id), valid), 'Materia')
    },
    deleteSubject: (id: unknown) => must(repo.deleteSubject(checkId(id)) || null, 'Materia'),
    subjectDeleteImpact: (id: unknown) => repo.subjectDeleteImpact(checkId(id)),

    listExams: (subjectId: unknown) => repo.listExams(checkId(subjectId)),
    createExam: (input: unknown) => {
      const valid = parse(examInput, input)
      must(repo.getSubject(valid.subjectId), 'Materia')
      return repo.createExam(valid)
    },
    updateExam: (id: unknown, input: unknown) => {
      const valid = parse(examInput, input)
      must(repo.getSubject(valid.subjectId), 'Materia')
      return must(repo.updateExam(checkId(id), valid), 'Esame')
    },
    deleteExam: (id: unknown) => must(repo.deleteExam(checkId(id)) || null, 'Esame'),

    listPanieri: (subjectId: unknown) => repo.listPanieri(checkId(subjectId)),
    listCoursePanieri: (courseId: unknown) => repo.listCoursePanieri(checkId(courseId)),
    listAllPanieri: () => repo.listAllPanieri(),
    getPaniere: (id: unknown) => must(repo.getPaniere(checkId(id)), 'Paniere'),
    createPaniere: (input: unknown) => repo.createPaniere(placePaniere(parse(paniereInput, input))),
    updatePaniere: (id: unknown, input: unknown) =>
      must(repo.updatePaniere(checkId(id), placePaniere(parse(paniereInput, input))), 'Paniere'),
    deletePaniere: (id: unknown) => must(repo.deletePaniere(checkId(id)) || null, 'Paniere'),
    paniereDeleteImpact: (id: unknown) => repo.paniereDeleteImpact(checkId(id)),

    listQuestions: (filter: unknown) => repo.listQuestions(parse(questionFilter, filter ?? {})),
    getQuestion: (id: unknown) => must(repo.getQuestion(checkId(id)), 'Domanda'),
    createQuestion: (input: unknown) => {
      const valid = parse(questionInput, input)
      must(repo.getPaniere(valid.paniereId), 'Paniere')
      const q = repo.createQuestion(valid)
      hooks.onQuestionSaved?.(q.id)
      return q
    },
    updateQuestion: (id: unknown, input: unknown) => {
      const valid = parse(questionInput, input)
      must(repo.getPaniere(valid.paniereId), 'Paniere')
      const q = must(repo.updateQuestion(checkId(id), valid), 'Domanda')
      hooks.onQuestionSaved?.(q.id)
      return q
    },
    deleteQuestion: (id: unknown) => must(repo.deleteQuestion(checkId(id)) || null, 'Domanda'),

    /** Impegni nell'intervallo, con le ripetizioni espanse (senza fine indicata: fino a un anno da oggi). */
    listAgenda: (from?: unknown, to?: unknown) => {
      const f = optDate(from)
      const t = optDate(to)
      return expandAgenda(repo.listAgenda(f, t), f, t ?? addDays(localToday(), 366))
    },
    /** Impegni come sono salvati (una riga per serie): per esportarli. */
    listAgendaSeries: () => repo.listAgenda(null, null),
    createAgendaEvent: (input: unknown) => repo.createAgendaEvent(checkEventSubject(parse(agendaEventInput, input))),
    updateAgendaEvent: (id: unknown, input: unknown) =>
      must(repo.updateAgendaEvent(checkId(id), checkEventSubject(parse(agendaEventInput, input))), 'Impegno'),
    deleteAgendaEvent: (id: unknown) => must(repo.deleteAgendaEvent(checkId(id)) || null, 'Impegno')
  }
}

export type QuesitaService = ReturnType<typeof createService>
export type ServiceMethod = keyof QuesitaService
