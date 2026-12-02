import { describe, expect, it } from 'vitest'
import { courseInput, examInput, optionLetter, questionInput } from '../src/core/model'

describe('validazione del dominio', () => {
  it('rimuove gli spazi esterni e richiede il nome', () => {
    expect(courseInput.parse({ name: '  Ingegneria  ' })).toEqual({ name: 'Ingegneria', description: '' })
    expect(courseInput.safeParse({ name: '   ' }).success).toBe(false)
  })

  it('non altera il contenuto interno del testo', () => {
    const q = questionInput.parse({
      paniereId: 'p',
      kind: 'open',
      text: '  Riga 1\n\n   Riga 2  ',
      originalAnswerText: ' risposta  con  spazi '
    })
    expect(q.text).toBe('Riga 1\n\n   Riga 2')
    expect(q.originalAnswerText).toBe('risposta  con  spazi')
  })

  it('richiede almeno 2 opzioni per la scelta multipla', () => {
    const r = questionInput.safeParse({ paniereId: 'p', kind: 'multiple_choice', text: 'Domanda?', options: [{ text: 'A' }] })
    expect(r.success).toBe(false)
  })

  it('accetta una scelta multipla senza risposta indicata dalla fonte', () => {
    const r = questionInput.parse({
      paniereId: 'p',
      kind: 'multiple_choice',
      text: 'Domanda?',
      options: [{ text: 'Uno' }, { text: 'Due' }]
    })
    expect(r.options.every((o) => !o.isOriginalCorrect)).toBe(true)
  })

  it('rifiuta opzioni su domande aperte e risposta testuale sulla scelta multipla', () => {
    expect(
      questionInput.safeParse({ paniereId: 'p', kind: 'open', text: 'D?', options: [{ text: 'A' }] }).success
    ).toBe(false)
    expect(
      questionInput.safeParse({
        paniereId: 'p',
        kind: 'multiple_choice',
        text: 'D?',
        originalAnswerText: 'A',
        options: [{ text: 'A' }, { text: 'B' }]
      }).success
    ).toBe(false)
  })

  it('valida le date degli esami', () => {
    expect(examInput.parse({ subjectId: 's', name: 'Appello', date: '2027-01-15' }).date).toBe('2027-01-15')
    expect(examInput.safeParse({ subjectId: 's', name: 'Appello', date: '15/01/2027' }).success).toBe(false)
    expect(examInput.parse({ subjectId: 's', name: 'Appello' }).date).toBeNull()
  })

  it('calcola le lettere delle opzioni', () => {
    expect([0, 1, 25].map(optionLetter)).toEqual(['A', 'B', 'Z'])
  })
})
