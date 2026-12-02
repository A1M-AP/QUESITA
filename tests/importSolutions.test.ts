import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openService, seed, tempDir } from './helpers'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteImportStore } from '../src/db/importStore'
import { createImportService } from '../src/core/import/service'
import { parseDocumentText } from '../src/core/import/textParser'
import { answerAfterQuestion, mergeSolutions } from '../src/core/import/solutions'
import { analyzeCandidates } from '../src/core/import/analyze'
import { UserFacingError } from '../src/core/errors'

// Formato tipico dei panieri: lezioni con numerazione che riparte, opzioni senza lettera, nessuna risposta.
const PANIERE = [
  'Corso di prova',
  'Lezione 002',
  '01. Quale linguaggio si usa nelle celle di testo di un notebook?',
  'CSS',
  'Markdown',
  'Python',
  '02. Descrivi le caratteristiche principali di un notebook e dei suoi vantaggi.',
  'Lezione 003',
  '01. Quale operatore verifica l\'uguaglianza tra due valori?',
  '=',
  '==',
  'is',
  '02. Che cosa è una variabile?',
  'nome',
  'valore',
  'Powered by TCPDF (www.tcpdf.org)'
]

// Formato del manuale delle soluzioni: intestazione spezzata, parti A/B, opzione marcata, risposte aperte senza etichetta.
const SOLUZIONI = [
  'Manuale delle soluzioni',
  'Lezione',
  '002',
  'Notebook paniere pag. 1 · 1 chiuse · 1 aperte',
  'PARTE A – Domande a risposta multipla',
  'DOMANDA 01 Quale linguaggio si usa nelle celle di testo di un notebook?',
  'A) CSS',
  'B) ✓ Markdown',
  'C) Python',
  'SPIEGAZIONE: Le celle di testo usano Markdown.',
  'PARTE B – Domande a risposta aperta',
  'DOMANDA 02 Descrivi le caratteristiche principali di un notebook e dei suoi',
  'vantaggi. Un notebook unisce codice, testo e risultati in un unico documento.',
  'Si esegue cella per cella.',
  'Lezione 003 Operatori paniere pag. 2 · 2 chiuse · 0 aperte',
  'PARTE A – Domande a risposta multipla',
  'DOMANDA 01 Quale operatore verifica l\'uguaglianza tra due valori? DA VERIFICARE',
  'A) =',
  'B) ✓ ==',
  'C) is',
  'DOMANDA 02 Che cosa è una variabile?',
  'A) nome',
  'B) valore',
  'Sezione finale – Riepilogo delle soluzioni',
  '1. Chiave delle risposte alle domande chiuse',
  'L002 01 B',
  'L003 01 B* 02 A',
  '2. Quesiti ambigui o da verificare: la 01 e la 02 della lezione 3 vanno ricontrollate.'
]

const parse = (lines: string[]) => parseDocumentText([{ page: 1, lines }]).candidates

describe('file delle soluzioni', () => {
  it('legge il manuale delle soluzioni senza confondere il riepilogo finale con domande', () => {
    const sol = analyzeCandidates(parse(SOLUZIONI), [])
    expect(sol).toHaveLength(4)
    expect(sol.map((c) => `${c.source.section}/${c.source.number}`)).toEqual([
      'Lezione 002/1',
      'Lezione 002/2',
      'Lezione 003/1',
      'Lezione 003/2'
    ])
    expect(sol[1]!.kind).toBe('open')
    // Per la 003/02 nessuna opzione è marcata: vale la chiave finale (A).
    expect(sol[3]!.options[0]!.isOriginalCorrect).toBe(true)
    expect(sol[2]!.issues.some((i) => i.code === 'flagged_in_source')).toBe(true)
  })

  it('separa la risposta aperta dal testo della domanda', () => {
    expect(answerAfterQuestion('Che cosa è X?', 'Che cosa è X? X è una lettera.')).toBe('X è una lettera.')
    expect(answerAfterQuestion('Che cosa è X?', 'Tutt’altro testo')).toBeNull()
  })

  it('associa le soluzioni per lezione e numero e non sovrascrive le risposte esistenti', () => {
    const paniere = analyzeCandidates(parse(PANIERE), [])
    expect(paniere).toHaveLength(4)
    expect(paniere.at(-1)!.options.map((o) => o.text)).toEqual(['nome', 'valore'])
    // Una risposta già presente e diversa deve restare e generare un avviso.
    paniere[3]!.options[1]!.isOriginalCorrect = true

    const m = mergeSolutions(paniere, parse(SOLUZIONI))
    const out = analyzeCandidates(m.candidates, [])
    expect(m.stats).toMatchObject({ matched: 4, answered: 3, conflicts: 1, flagged: 1, unmatchedSolutions: 0 })
    expect(out[0]!.options.map((o) => o.isOriginalCorrect)).toEqual([false, true, false])
    expect(out[0]!.answerSource).toBe('solutions_file')
    expect(out[0]!.extractedAnswer).toBe('B')
    expect(out[0]!.notes).toContain('Markdown')
    expect(out[1]!.originalAnswerText).toBe('Un notebook unisce codice, testo e risultati in un unico documento. Si esegue cella per cella.')
    expect(out[2]!.options[1]!.isOriginalCorrect).toBe(true)
    expect(out[2]!.issues.some((i) => i.code === 'flagged_in_source')).toBe(true)
    expect(out[3]!.options.map((o) => o.isOriginalCorrect)).toEqual([false, true])
    expect(out[3]!.issues.some((i) => i.code === 'answer_conflict')).toBe(true)
  })

  it('non associa una soluzione se il testo della domanda è diverso', () => {
    const paniere = parse(['Lezione 002', '01. Una domanda completamente diversa da quella delle soluzioni?', 'a', 'b'])
    const m = mergeSolutions(paniere, parse(SOLUZIONI))
    expect(m.stats.matched).toBe(0)
  })
})

let cleanup: () => void = () => {}
afterEach(() => cleanup())

describe('servizio: soluzioni nella bozza', () => {
  it('aggiunge le soluzioni alla bozza, le salva con la provenienza e rifiuta lo stesso file due volte', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const s = openService(join(t.dir, 'q.sqlite'))
    const ids = seed(s.service)
    const imports = createImportService(new SqliteImportStore(s.db), new SqliteRepository(s.db))
    const v = imports.start({
      paniereId: ids.paniere.id,
      fileName: 'paniere.pdf',
      fileKind: 'pdf',
      fileSha256: 'p1',
      fileSize: 100,
      candidates: parse(PANIERE).map((c) => ({ ...c, source: { ...c.source, page: 1 } })),
      report: { pageCount: 1, pagesWithoutText: [], notes: [] },
      csv: null,
      archiveOriginal: false
    })
    const after = imports.addSolutions(v.batch.id, { fileName: 'soluzioni.txt', fileSha256: 's1', candidates: parse(SOLUZIONI) })
    expect(after.draft!.solutions).toHaveLength(1)
    expect(after.draft!.report.notes.at(-1)).toContain('soluzioni.txt')
    expect(() => imports.addSolutions(v.batch.id, { fileName: 'soluzioni.txt', fileSha256: 's1', candidates: parse(SOLUZIONI) })).toThrow(UserFacingError)

    imports.commit(v.batch.id)
    const list = s.service.listQuestions({ paniereId: ids.paniere.id })
    const q = s.service.getQuestion(list.find((x) => x.text.startsWith('Quale linguaggio'))!.id)
    expect(q.options.find((o) => o.isOriginalCorrect)?.text).toBe('Markdown')
    expect(q.importInfo!.ref).toBe('pag. 1, Lezione 002, domanda 1 · risposta da "soluzioni.txt"')
    expect(q.importInfo!.extractedAnswer).toBe('B')
    s.db.close()
  })
})
