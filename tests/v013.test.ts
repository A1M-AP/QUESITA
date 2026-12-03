import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteQuizStore } from '../src/db/quizStore'
import { SqliteStatsStore } from '../src/db/statsStore'
import { createService } from '../src/core/service'
import { createQuizService } from '../src/core/quiz/service'
import { UserFacingError } from '../src/core/errors'
import { dueEventReminders, occurrenceDates, parseIcs, toIcs } from '../src/core/agenda'
import { csvCell, questionsCsv, questionsHtml, resultsCsv } from '../src/core/exporting'
import type { AgendaEvent } from '../src/core/model'
import { seed, tempDir } from './helpers'

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const c of cleanups.splice(0).reverse()) c()
})

function open() {
  const t = tempDir()
  const opened = openDatabase(join(t.dir, 'q.sqlite'))
  cleanups.push(() => {
    opened.db.close()
    t.cleanup()
  })
  const repo = new SqliteRepository(opened.db)
  return { db: opened.db, repo, service: createService(repo), stats: new SqliteStatsStore(opened.db) }
}

const mc = (paniereId: string, text: string, correct = 1) => ({
  paniereId,
  kind: 'multiple_choice' as const,
  text,
  originalAnswerText: '',
  notes: '',
  options: ['Uno', 'Due', 'Tre'].map((x, i) => ({ text: x, isOriginalCorrect: i === correct }))
})

const ev = (over: Partial<AgendaEvent>): AgendaEvent => ({
  id: 'e1',
  title: 'Lezione',
  kind: 'lezione',
  date: '2026-12-01',
  startTime: '10:00',
  endTime: '12:00',
  location: '',
  notes: '',
  subjectId: null,
  recurrence: 'none',
  recurrenceUntil: null,
  reminderMinutes: null,
  seriesDate: '2026-12-01',
  createdAt: 'x',
  updatedAt: 'x',
  ...over
})

describe('impegni ricorrenti', () => {
  it('calcola le ripetizioni settimanali, ogni due settimane e mensili', () => {
    expect(occurrenceDates(ev({ recurrence: 'weekly' }), '2026-12-10', '2026-12-31')).toEqual(['2026-12-15', '2026-12-22', '2026-12-29'])
    expect(occurrenceDates(ev({ recurrence: 'biweekly', recurrenceUntil: '2026-12-29' }), null, '2027-03-01')).toEqual([
      '2026-12-01',
      '2026-12-15',
      '2026-12-29'
    ])
    // Il 31 non esiste in tutti i mesi: quei mesi si saltano.
    expect(occurrenceDates(ev({ date: '2027-01-31', recurrence: 'monthly' }), null, '2027-06-30')).toEqual(['2027-01-31', '2027-03-31', '2027-05-31'])
    expect(occurrenceDates(ev({ recurrence: 'daily' }), '2026-11-01', '2026-12-03')).toEqual(['2026-12-01', '2026-12-02', '2026-12-03'])
    expect(occurrenceDates(ev({}), '2026-12-02', '2026-12-31')).toEqual([])
  })

  it('salva ripetizione e promemoria e li espande nell’elenco', () => {
    const { service } = open()
    const e = service.createAgendaEvent({ title: 'Lezione del martedì', kind: 'lezione', date: '2026-12-01', startTime: '09:00', recurrence: 'weekly', recurrenceUntil: '2026-12-22', reminderMinutes: 15 })
    expect(e.recurrence).toBe('weekly')
    expect(e.reminderMinutes).toBe(15)
    service.createAgendaEvent({ title: 'Consegna', kind: 'scadenza', date: '2026-12-10' })
    const list = service.listAgenda('2026-12-05', '2026-12-31')
    expect(list.map((x) => `${x.date} ${x.title}`)).toEqual([
      '2026-12-08 Lezione del martedì',
      '2026-12-10 Consegna',
      '2026-12-15 Lezione del martedì',
      '2026-12-22 Lezione del martedì'
    ])
    expect(list[0]!.seriesDate).toBe('2026-12-01')
    expect(service.listAgendaSeries()).toHaveLength(2)
    expect(() => service.createAgendaEvent({ title: 'X', date: '2026-12-10', recurrence: 'weekly', recurrenceUntil: '2026-12-01' })).toThrow(UserFacingError)
    // Senza ripetizione la data di fine non viene salvata.
    const one = service.updateAgendaEvent(e.id, { title: 'Una volta', date: '2026-12-01', recurrence: 'none', recurrenceUntil: '2026-12-22' })
    expect(one.recurrenceUntil).toBeNull()
  })

  it('mostra il promemoria nel minuto scelto, anche per un impegno di domani', () => {
    const e = ev({ date: '2026-12-04', startTime: '10:00', reminderMinutes: 1440 })
    expect(dueEventReminders([e], new Date(2026, 11, 3, 10, 2))).toHaveLength(1)
    expect(dueEventReminders([e], new Date(2026, 11, 3, 9, 58))).toHaveLength(0)
    expect(dueEventReminders([e], new Date(2026, 11, 3, 10, 30))).toHaveLength(0)
    expect(dueEventReminders([ev({ reminderMinutes: null })], new Date(2026, 11, 1, 10, 0))).toHaveLength(0)
  })
})

describe('calendario .ics', () => {
  it('esporta e reimporta impegni, ripetizioni, promemoria ed esami', () => {
    const ics = toIcs(
      [
        ev({ title: 'Webinar; diritto, privato', kind: 'webinar', location: 'https://example.org/w', notes: 'Riga 1\nRiga 2', reminderMinutes: 30 }),
        ev({ id: 'e2', title: 'Studio', kind: 'studio', startTime: null, endTime: null, recurrence: 'biweekly', recurrenceUntil: '2027-01-31' })
      ],
      { exams: [{ id: 'x', name: 'Diritto privato', date: '2027-02-01', subjectName: 'Diritto' }] }
    )
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270131')
    const back = parseIcs(ics)
    expect(back.skipped).toBe(0)
    expect(back.events).toHaveLength(3)
    const [w, st, exam] = back.events
    expect(w).toMatchObject({ title: 'Webinar; diritto, privato', kind: 'webinar', date: '2026-12-01', startTime: '10:00', endTime: '12:00', location: 'https://example.org/w', notes: 'Riga 1\nRiga 2', reminderMinutes: 30 })
    expect(st).toMatchObject({ title: 'Studio', startTime: null, recurrence: 'biweekly', recurrenceUntil: '2027-01-31' })
    expect(exam).toMatchObject({ title: 'Esame: Diritto privato', date: '2027-02-01' })
  })

  it('legge file di altri calendari e salta le regole non supportate', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'DTSTART;TZID=Europe/Rome:20261205T143000',
      'DTEND;TZID=Europe/Rome:20261205T160000',
      'SUMMARY:Ricevimento del',
      '  professore',
      'BEGIN:VALARM',
      'TRIGGER:-P1D',
      'END:VALARM',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'DTSTART:20261206T090000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO,WE',
      'SUMMARY:Due volte a settimana',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Senza data',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n')
    const r = parseIcs(text)
    expect(r.events).toHaveLength(1)
    expect(r.skipped).toBe(2)
    expect(r.events[0]).toMatchObject({ title: 'Ricevimento del professore', date: '2026-12-05', startTime: '14:30', endTime: '16:00', reminderMinutes: 1440 })
  })
})

describe('esportazione', () => {
  it('neutralizza le formule nel CSV e fa l’escape nell’HTML', () => {
    expect(csvCell('=SOMMA(A1)')).toBe(`"'=SOMMA(A1)"`)
    expect(csvCell('Dice "sì"')).toBe('"Dice ""sì"""')
    const qs = [
      { paniereName: 'P', subjectName: 'M', kind: 'multiple_choice' as const, text: '<b>Quale?</b>', options: [{ text: 'A', correct: false }, { text: 'B', correct: true }], answerText: '', note: 'mia nota' },
      { paniereName: 'P', subjectName: 'M', kind: 'open' as const, text: 'Spiega', options: [], answerText: 'Perché sì', note: '' }
    ]
    const csv = questionsCsv(qs, true)
    expect(csv.startsWith('﻿"Paniere";"Materia";"Tipo";"Domanda";"A";"B";"Risposta esatta";"Nota personale"')).toBe(true)
    expect(csv).toContain('"B";"mia nota"')
    expect(questionsCsv(qs, false)).not.toContain('Risposta esatta')
    const html = questionsHtml('Titolo <x>', qs, { withAnswers: true, answersAtEnd: true })
    expect(html).toContain('&lt;b&gt;Quale?&lt;/b&gt;')
    expect(html).not.toContain('<b>Quale?</b>')
    expect(html).toContain('<h2>Risposte</h2>')
    const inline = questionsHtml('T', [{ ...qs[0]!, options: [{ text: 'una risposta lunga', correct: true }] }], { withAnswers: true, answersAtEnd: false })
    expect(inline).toContain('una risposta&nbsp;lunga&nbsp;✓')
    expect(resultsCsv([{ title: 'Quiz', createdAt: new Date().toISOString(), finishedAt: null, total: 4, correct: 3, wrong: 1, skipped: 0, score: null }])).toContain('"75%"')
  })
})

describe('note, timer, statistiche e ricerca', () => {
  it('salva le note personali e le mostra in lettura e nei quiz, non durante la simulazione', () => {
    const { service, db, repo, stats } = open()
    const ids = seed(service)
    const q = service.createQuestion(mc(ids.paniere.id, 'Domanda con nota'))
    stats.setNote(q.id, 'Ricorda: è la seconda', 'x')
    expect(stats.getNote(q.id)?.text).toBe('Ricorda: è la seconda')
    const quiz = createQuizService(new SqliteQuizStore(db), repo)
    expect(quiz.study({}).items[0]!.note).toBe('Ricorda: è la seconda')
    expect(quiz.createSession({ kind: 'practice' }).items[0]!.note).toBe('Ricorda: è la seconda')
    const exam = quiz.createSession({ kind: 'exam' })
    expect(exam.items[0]!.note).toBe('')
    expect(quiz.finish(exam.session.id).items[0]!.note).toBe('Ricorda: è la seconda')
    stats.setNote(q.id, '', 'y')
    expect(stats.getNote(q.id)).toBeNull()
  })

  it('flashcard: risposta visibile subito, autovalutazione anche per la scelta multipla', () => {
    const { service, db, repo } = open()
    const ids = seed(service)
    service.createQuestion(mc(ids.paniere.id, 'Carta'))
    const quiz = createQuizService(new SqliteQuizStore(db), repo)
    const v = quiz.createSession({ kind: 'exam', flashcards: true })
    expect(v.session.kind).toBe('review')
    expect(v.session.flashcards).toBe(true)
    expect(v.session.title.startsWith('Flashcard')).toBe(true)
    expect(v.items[0]!.expected).toHaveLength(1)
    const after = quiz.answer(v.session.id, v.items[0]!.id, { type: 'open', text: '', selfAssessment: 'wrong' })
    expect(after.items[0]!.outcome).toBe('wrong')
    // La carta sbagliata entra subito nel ripasso di oggi.
    expect(quiz.sourceCounts([]).due).toBe(1)
    // In un quiz normale l'autovalutazione non vale per la scelta multipla.
    const normal = quiz.createSession({ kind: 'practice' })
    expect(() => quiz.answer(normal.session.id, normal.items[0]!.id, { type: 'open', text: '', selfAssessment: 'correct' })).toThrow(UserFacingError)
  })

  it('registra il tempo di studio e calcola le statistiche per materia', () => {
    const { service, db, repo, stats } = open()
    const ids = seed(service)
    const free = service.createPaniere({ name: 'Libero' })
    const q1 = service.createQuestion(mc(ids.paniere.id, 'Prima'))
    service.createQuestion(mc(ids.paniere.id, 'Seconda'))
    service.createQuestion(mc(free.id, 'Libera'))
    const quiz = createQuizService(new SqliteQuizStore(db), repo)
    const s = quiz.createSession({ kind: 'practice', paniereIds: [ids.paniere.id], count: 10 })
    for (const it of s.items) quiz.answer(s.session.id, it.id, { type: 'choice', selected: [it.questionId === q1.id ? wrongLetter(s, it.id) : rightLetter(s, it.id)] })
    stats.addTimer({ subjectId: ids.subject.id, label: 'cap. 1', startedAt: new Date().toISOString(), minutes: 25 })
    stats.addTimer({ subjectId: null, label: '', startedAt: new Date().toISOString(), minutes: 10 })
    const by = stats.subjectStats('2000-01-01')
    const subj = by.find((x) => x.subjectId === ids.subject.id)!
    expect(subj).toMatchObject({ subjectName: 'Diritto privato', courseName: 'Giurisprudenza', eligible: 2, seen: 2, lastCorrect: 1, lastWrong: 1, answers: 2, correct: 1, minutes: 25 })
    expect(subj.weeks).toHaveLength(1)
    expect(by.find((x) => x.subjectId === null)).toMatchObject({ eligible: 1, seen: 0, minutes: 10 })
    expect(stats.mostWrong(5).map((w) => w.text)).toEqual(['Prima'])
    expect(stats.minutesByDay('2000-01-01').reduce((n, d) => n + d.minutes, 0)).toBe(35)
    expect(stats.listTimer('2000-01-01')).toHaveLength(2)
    expect(stats.deleteTimer(stats.listTimer('2000-01-01')[0]!.id)).toBe(true)
  })

  it('cerca in domande, panieri, materie, esami e impegni', () => {
    const { service, stats } = open()
    const ids = seed(service)
    service.createQuestion(mc(ids.paniere.id, 'Che cos’è il contratto di locazione?'))
    service.createExam({ subjectId: ids.subject.id, name: 'Appello di privato', date: '2027-01-20' })
    service.createAgendaEvent({ title: 'Webinar privato', kind: 'webinar', date: '2026-12-12' })
    const kinds = stats.search('privato', 5).map((h) => h.kind)
    expect(kinds).toEqual(expect.arrayContaining(['subject', 'exam', 'event']))
    expect(stats.search('locazione contratto', 5)).toMatchObject([{ kind: 'question' }])
    expect(stats.search('100%_', 5)).toEqual([])
  })
})

function rightLetter(v: { items: Array<{ id: string; options: Array<{ letter: string; text: string }> }> }, itemId: string) {
  return v.items.find((i) => i.id === itemId)!.options.find((o) => o.text === 'Due')!.letter
}
function wrongLetter(v: { items: Array<{ id: string; options: Array<{ letter: string; text: string }> }> }, itemId: string) {
  return v.items.find((i) => i.id === itemId)!.options.find((o) => o.text === 'Uno')!.letter
}
