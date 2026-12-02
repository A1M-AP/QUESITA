import { describe, expect, it } from 'vitest'
import { parseDocumentText, stripRepeatedLines } from '../src/core/import/textParser'
import { analyzeCandidates } from '../src/core/import/analyze'

const page = (page: number, text: string) => ({ page, lines: text.split('\n') })
const correct = (c: { options: Array<{ isOriginalCorrect: boolean }> }) =>
  c.options.flatMap((o, i) => (o.isOriginalCorrect ? [String.fromCharCode(65 + i)] : [])).join(',')

describe('riconoscimento domande dal testo', () => {
  it('riconosce domande numerate, opzioni e opzione marcata con asterisco', () => {
    const doc = parseDocumentText([
      page(
        1,
        `PANIERE DI DIRITTO PRIVATO
Istruzioni: una sola risposta esatta.
1. Quale tra i seguenti è un elemento essenziale
del contratto?
a) La forma, sempre
*b) La causa
c) Il termine
d) La condizione
2) La capacità giuridica si acquista:
A. Con la maggiore età
B. Con la nascita ✓
C. Con il matrimonio`
      )
    ])
    expect(doc.candidates).toHaveLength(2)
    const [q1, q2] = doc.candidates
    expect(q1!.text).toBe('Quale tra i seguenti è un elemento essenziale del contratto?')
    expect(q1!.options.map((o) => o.text)).toEqual(['La forma, sempre', 'La causa', 'Il termine', 'La condizione'])
    expect(correct(q1!)).toBe('B')
    expect(q1!.answerSource).toBe('marked')
    expect(q1!.source).toEqual({ page: 1, line: 3, number: 1 })
    expect(correct(q2!)).toBe('B')
    expect(q2!.options[1]!.text).toBe('Con la nascita')
    expect(doc.notes.join(' ')).toMatch(/2 righe prima della prima domanda/)
  })

  it('usa la riga "Risposta:" e le risposte aperte', () => {
    const doc = parseDocumentText([
      page(
        1,
        `1. Cos'è la prescrizione?
Risposta: L'estinzione di un diritto per il mancato
esercizio protratto nel tempo.
2. Il codice civile vigente è del:
a) 1865
b) 1942
c) 1948
Risposta corretta: b)`
      )
    ])
    const [q1, q2] = doc.candidates
    expect(q1!.kind).toBe('open')
    expect(q1!.originalAnswerText).toBe("L'estinzione di un diritto per il mancato esercizio protratto nel tempo.")
    expect(q2!.kind).toBe('multiple_choice')
    expect(q2!.options.map((o) => o.text)).toEqual(['1865', '1942', '1948'])
    expect(correct(q2!)).toBe('B')
    expect(q2!.answerSource).toBe('answer_line')
  })

  it('associa la chiave delle risposte in una sezione separata, anche su un’altra pagina', () => {
    const doc = parseDocumentText([
      page(1, `1. Domanda uno?\na) x\nb) y\n2. Domanda due?\na) x\nb) y\nc) z`),
      page(2, `3. Domanda tre?\na) x\nb) y`),
      page(3, `SOLUZIONI\n1 B   2 c\n3) A`)
    ])
    expect(doc.candidates.map(correct)).toEqual(['B', 'C', 'A'])
    expect(doc.candidates.every((c) => c.answerSource === 'answer_key')).toBe(true)
  })

  it('segnala conflitti tra marcatura e chiave senza scegliere da solo', () => {
    const doc = parseDocumentText([page(1, `1. Domanda?\n*a) x\nb) y\nRisposte\n1 B`)])
    const q = doc.candidates[0]!
    expect(q.issues.map((i) => i.code)).toContain('answer_conflict')
  })

  it('segnala risposte fuori dalle opzioni e domande senza risposta', () => {
    const doc = parseDocumentText([page(1, `1. Prima?\na) x\nb) y\nRisposta: D\n2. Seconda?\na) x\nb) y`)])
    const [q1, q2] = analyzeCandidates(doc.candidates, [])
    expect(q1!.issues.map((i) => i.code)).toContain('answer_out_of_range')
    expect(q2!.issues.map((i) => i.code)).toContain('no_answer')
    expect(q1!.confidence).toBeLessThan(0.8)
  })

  it('non confonde opzioni con numeri e non inventa domande', () => {
    const doc = parseDocumentText([
      page(1, `1. In che anno entra in vigore la Costituzione?\na) 1946\nb) 1948\n2) Testo della seconda?\na) 2.\nb) 3.`)
    ])
    expect(doc.candidates).toHaveLength(2)
    expect(doc.candidates[0]!.options).toHaveLength(2)
  })

  it('ignora una numerazione fuori sequenza come continuazione del testo', () => {
    const doc = parseDocumentText([page(1, `1. Indica quale articolo:\n5. Comma riportato nel testo\na) primo\nb) secondo`)])
    expect(doc.candidates).toHaveLength(1)
    expect(doc.candidates[0]!.text).toBe('Indica quale articolo: 5. Comma riportato nel testo')
  })

  it('rimuove intestazioni ripetute e numeri di pagina', () => {
    const pages = [1, 2, 3].map((n) => page(n, `Università di Esempio\n${n}. Domanda ${n}?\na) x\nb) y\nPagina ${n} di 3`))
    expect(stripRepeatedLines(pages)[0]!.lines).toEqual(['1. Domanda 1?', 'a) x', 'b) y'])
    expect(parseDocumentText(pages).candidates).toHaveLength(3)
  })
})

describe('analisi e duplicati', () => {
  it('rileva duplicati nel file e nel paniere, e salta di default quelli esistenti', () => {
    const doc = parseDocumentText([page(1, `1. Cos'è il dolo?\nRisposta: Volontà\n2. COS'È IL DOLO\nRisposta: Volontà\n3. Nuova?\nRisposta: Sì`)])
    const out = analyzeCandidates(doc.candidates, [{ id: 'q1', text: "cos'e il dolo?", answer: 'Altro' }])
    expect(out[0]!.duplicate).toMatchObject({ questionId: 'q1', sameAnswer: false, action: 'skip' })
    expect(out[0]!.include).toBe(false)
    expect(out[1]!.issues.map((i) => i.code)).toContain('duplicate_in_file')
    expect(out[2]!.duplicate).toBeNull()
    expect(out[2]!.include).toBe(true)
  })

  it('dopo una modifica manuale i problemi di estrazione spariscono, quelli strutturali restano', () => {
    const doc = parseDocumentText([page(1, `1. Domanda?\n*a) x\nb) y\nRisposte\n1 B`)])
    const edited = { ...doc.candidates[0]!, edited: true, text: '' }
    const [out] = analyzeCandidates([edited], [])
    expect(out!.issues.map((i) => i.code)).toEqual(['empty_text'])
  })
})
