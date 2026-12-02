import { describe, expect, it } from 'vitest'
import { analyzeCsv, csvToCandidates, detectDelimiter, parseCsv } from '../src/core/import/csv'

describe('CSV', () => {
  it('gestisce virgolette, a capo nelle celle e BOM', () => {
    const rows = parseCsv('﻿a;"b;c";"riga 1\nriga 2";"con ""virgolette"""\n1;2;3;4\n', ';')
    expect(rows).toEqual([
      ['a', 'b;c', 'riga 1\nriga 2', 'con "virgolette"'],
      ['1', '2', '3', '4']
    ])
  })

  it('riconosce il separatore', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';')
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',')
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t')
  })

  it('mappa le colonne dalle intestazioni e converte la risposta in lettera', () => {
    const state = analyzeCsv(
      'Domanda;A;B;C;Risposta corretta;Note\n' +
        'Capitale d’Italia?;Milano;Roma;Napoli;B;\n' +
        'Definisci il dolo;;;;Volontà dell’evento;Art. 43 c.p.\n' +
        'Quanti giorni ha una settimana?;5;7;10;7;\n'
    )
    expect(state.hasHeader).toBe(true)
    expect(state.roles).toEqual(['question', 'option', 'option', 'option', 'answer', 'notes'])
    const [q1, q2, q3] = csvToCandidates(state)
    expect(q1!.options.map((o) => o.isOriginalCorrect)).toEqual([false, true, false])
    expect(q1!.source).toEqual({ line: 2 })
    expect(q2!.kind).toBe('open')
    expect(q2!.originalAnswerText).toBe('Volontà dell’evento')
    expect(q2!.notes).toBe('Art. 43 c.p.')
    // "7" è il testo di un'opzione ma anche un numero: se fuori range viene segnalato, non indovinato.
    expect(q3!.issues.map((i) => i.code)).toContain('answer_out_of_range')
  })

  it('senza intestazione usa la prima colonna come domanda e l’ultima come risposta', () => {
    const state = analyzeCsv('Domanda uno?,x,y,z,a\nDomanda due?,x,y,z,C\n')
    expect(state.hasHeader).toBe(false)
    expect(state.roles).toEqual(['question', 'option', 'option', 'option', 'answer'])
    expect(csvToCandidates(state).map((c) => c.options.findIndex((o) => o.isOriginalCorrect))).toEqual([0, 2])
  })

  it('riconosce l’opzione marcata con asterisco nella cella', () => {
    const state = analyzeCsv('Domanda;Opzione 1;Opzione 2\nD?;*Sì;No\n')
    const [q] = csvToCandidates(state)
    expect(q!.options).toEqual([
      { text: 'Sì', isOriginalCorrect: true },
      { text: 'No', isOriginalCorrect: false }
    ])
  })
})
