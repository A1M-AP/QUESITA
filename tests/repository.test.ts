import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { UserFacingError } from '../src/core/errors'
import { openService, seed, tempDir } from './helpers'

let cleanup: () => void = () => {}
afterEach(() => cleanup())

function setup() {
  const t = tempDir()
  cleanup = t.cleanup
  const file = join(t.dir, 'q.sqlite')
  return { file, ...openService(file) }
}

const mc = (paniereId: string, text = 'Qual è la capitale d’Italia?') => ({
  paniereId,
  kind: 'multiple_choice' as const,
  text,
  options: [
    { text: 'Milano' },
    { text: 'Roma', isOriginalCorrect: true },
    { text: 'Napoli' }
  ]
})

describe('persistenza', () => {
  it('i dati restano dopo la chiusura e la riapertura del database', () => {
    const { file, db, service } = setup()
    const { paniere } = seed(service)
    const q = service.createQuestion(mc(paniere.id))
    db.close()

    const again = openService(file)
    const loaded = again.service.getQuestion(q.id)
    expect(loaded.text).toBe('Qual è la capitale d’Italia?')
    expect(loaded.options.map((o) => [o.position, o.text, o.isOriginalCorrect])).toEqual([
      [0, 'Milano', false],
      [1, 'Roma', true],
      [2, 'Napoli', false]
    ])
    expect(loaded.origin).toBe('manual')
    again.db.close()
  })

  it('aggiorna una domanda sostituendo le opzioni in modo atomico', () => {
    const { db, service } = setup()
    const { paniere } = seed(service)
    const q = service.createQuestion(mc(paniere.id))
    const updated = service.updateQuestion(q.id, {
      paniereId: paniere.id,
      kind: 'open',
      text: 'Definisci il contratto',
      originalAnswerText: 'Accordo tra due o più parti…'
    })
    expect(updated.kind).toBe('open')
    expect(updated.options).toEqual([])
    expect(updated.originalAnswerText).toBe('Accordo tra due o più parti…')
    expect(updated.createdAt).toBe(q.createdAt)

    // Un aggiornamento non valido non tocca i dati salvati.
    expect(() => service.updateQuestion(q.id, { ...mc(paniere.id), options: [{ text: 'solo una' }] })).toThrow(
      UserFacingError
    )
    expect(service.getQuestion(q.id).text).toBe('Definisci il contratto')
    db.close()
  })
})

describe('struttura e cancellazioni', () => {
  it('calcola l’impatto e cancella a cascata corso → materie → panieri → domande', () => {
    const { db, service } = setup()
    const { course, subject, paniere } = seed(service)
    service.createExam({ subjectId: subject.id, name: 'Appello', date: '2027-02-01' })
    service.createQuestion(mc(paniere.id))
    service.createQuestion(mc(paniere.id, 'Seconda domanda?'))

    expect(service.courseDeleteImpact(course.id)).toEqual({ lessons: 0, subjects: 1, exams: 1, panieri: 1, questions: 2 })
    service.deleteCourse(course.id)
    const counts = service.dashboard().counts
    expect(counts).toEqual({ courses: 0, subjects: 0, panieri: 0, questions: 0, exams: 0 })
    expect((db.prepare('SELECT COUNT(*) n FROM question_options').get() as { n: number }).n).toBe(0)
    db.close()
  })

  it('segnala elementi inesistenti con un errore comprensibile', () => {
    const { db, service } = setup()
    expect(() => service.getCourse('non-esiste')).toThrow('Corso non trovato')
    expect(() => service.createSubject({ courseId: 'non-esiste', name: 'X' })).toThrow('Corso non trovato')
    expect(() => service.deleteQuestion('non-esiste')).toThrow('Domanda non trovata')
    db.close()
  })

  it('restituisce errori di validazione per campo', () => {
    const { db, service } = setup()
    try {
      service.createCourse({ name: '  ' })
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(UserFacingError)
      expect((e as UserFacingError).fields.name).toBe('Il nome è obbligatorio')
    }
    db.close()
  })
})

describe('ricerca e dashboard', () => {
  it('cerca nel testo, nelle opzioni e tratta i caratteri speciali come testo', () => {
    const { db, service } = setup()
    const { paniere, subject } = seed(service)
    service.createQuestion(mc(paniere.id))
    service.createQuestion({ paniereId: paniere.id, kind: 'open', text: 'Sconto del 50% sul prezzo?' })
    const other = service.createPaniere({ subjectId: subject.id, name: 'Altro' })
    service.createQuestion({ paniereId: other.id, kind: 'open', text: 'Domanda_con_underscore' })

    expect(service.listQuestions({ search: 'roma' })).toHaveLength(1)
    expect(service.listQuestions({ search: '50%' })).toHaveLength(1)
    expect(service.listQuestions({ search: '%' })).toHaveLength(1)
    expect(service.listQuestions({ search: '_con_' })).toHaveLength(1)
    expect(service.listQuestions({ paniereId: other.id })).toHaveLength(1)
    expect(service.listQuestions({ kind: 'open' })).toHaveLength(2)

    const mcItem = service.listQuestions({ kind: 'multiple_choice' })[0]!
    expect(mcItem.optionCount).toBe(3)
    expect(mcItem.hasOriginalAnswer).toBe(true)
    const openItem = service.listQuestions({ search: '50%' })[0]!
    expect(openItem.hasOriginalAnswer).toBe(false)
    expect(openItem.courseName).toBe('Giurisprudenza')
    db.close()
  })

  it('la dashboard riporta solo dati reali', () => {
    const { db, service } = setup()
    expect(service.dashboard()).toEqual({
      counts: { courses: 0, subjects: 0, panieri: 0, questions: 0, exams: 0 },
      recentPanieri: [],
      upcomingExams: []
    })
    const { subject, paniere } = seed(service)
    service.createQuestion(mc(paniere.id))
    service.createExam({ subjectId: subject.id, name: 'Passato', date: '2000-01-01' })
    service.createExam({ subjectId: subject.id, name: 'Futuro', date: '2999-01-01' })
    const d = service.dashboard()
    expect(d.counts.questions).toBe(1)
    expect(d.recentPanieri[0]?.questionCount).toBe(1)
    expect(d.upcomingExams.map((e) => e.name)).toEqual(['Futuro'])
    db.close()
  })
})
