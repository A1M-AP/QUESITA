import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openService, seed, tempDir } from './helpers'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteImportStore } from '../src/db/importStore'
import { SqliteLessonStore } from '../src/db/lessonStore'
import { createImportService } from '../src/core/import/service'
import { parseDocumentText } from '../src/core/import/textParser'
import { analyzeCsv, csvToCandidates } from '../src/core/import/csv'

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})
function setup() {
  const t = tempDir()
  const s = openService(join(t.dir, 'q.sqlite'))
  cleanups.push(() => {
    s.db.close()
    t.cleanup()
  })
  const repo = new SqliteRepository(s.db)
  return { ...s, repo, imports: createImportService(new SqliteImportStore(s.db), repo), ids: seed(s.service) }
}

// Testo inventato con la struttura delle banche dati dei concorsi.
const BANK = [
  'Ministero di prova',
  'Banca dati dei quesiti',
  'La risposta indicata con la lettera “A” è sempre quella esatta. BANCA DATI',
  '',
  'MATERIA PRIMA',
  '1. Prima domanda della materia: ',
  'A) Giusta.',
  'B) Sbagliata.',
  'C) Altra.',
  '2. Domanda con importo in euro: ',
  'A) La multa è pari, in ogni caso, a euro ',
  '1.032. Se il fatto è lieve la pena è ridotta.',
  'B) Nessuna delle risposte fornite.',
  'C) Una terza risposta che va a capo e finisce con la ',
  'parte l’esame delle persone indicate.giudiziaria\u0002D) Quarta incollata.',
  'MATERIA SECONDA',
  '3. Secondo il comma ',
  '1-bis, del codice: ',
  'A) Uno. BANCA DATI',
  'B) Due.',
  'C) Tre.',
  '4. Commette furto chi entra in un luogo destinato in tutto o in ',
  'parte a privata dimora? ',
  'A) Sì.',
  'B) No.',
  'BANCA DATI',
  '5. Ultima: ',
  'A) Uno. BANCA DATI',
  'B) Due. BANCA DATI',
  'C) Tre. BANCA DATI'
]

describe('banche dati dei concorsi', () => {
  it('riconosce la regola, le materie, i numeri con il punto e le opzioni incollate', () => {
    const d = parseDocumentText([{ page: 1, lines: BANK }])
    expect(d.answerRule).toBe('A')
    expect(d.candidates.map((c) => c.source.number)).toEqual([1, 2, 3, 4, 5])
    expect(d.sections).toEqual(['Materia prima', 'Materia seconda'])
    expect(d.candidates.map((c) => c.source.section)).toEqual(['Materia prima', 'Materia prima', 'Materia seconda', 'Materia seconda', 'Materia seconda'])
    const q2 = d.candidates[1]!
    expect(q2.options).toHaveLength(4)
    expect(q2.options[0]!.text).toContain('1.032. Se il fatto')
    expect(q2.options[3]!.text).toBe('Quarta incollata.')
    expect(d.candidates[2]!.text).toContain('1-bis')
    expect(d.candidates[3]!.text).toContain('parte a privata dimora')
    expect(d.candidates.every((c) => c.answerSource === 'document_rule' && c.options[0]!.isOriginalCorrect)).toBe(true)
    expect(JSON.stringify(d.candidates)).not.toContain('BANCA DATI')
  })

  it('senza la frase nel documento la regola non si applica da sola', () => {
    const d = parseDocumentText([{ page: 1, lines: BANK.slice(4) }])
    expect(d.answerRule).toBeNull()
    expect(d.candidates.every((c) => c.answerSource === 'none')).toBe(true)
  })

  it('la regola si attiva e si toglie nell’anteprima senza toccare le risposte già presenti', () => {
    const ctx = setup()
    const text = 'Domanda;A;B;C;Risposta\nCon risposta?;x;y;z;C\nSenza risposta?;x;y;z;\n'
    const csv = analyzeCsv(text)
    const v = ctx.imports.start({
      paniereId: ctx.ids.paniere.id, fileName: 'p.csv', fileKind: 'csv', fileSha256: 'r', fileSize: 1,
      candidates: csvToCandidates(csv), report: { pageCount: 0, pagesWithoutText: [], notes: [] }, csv, archiveOriginal: false
    })
    const on = ctx.imports.setAnswerRule(v.batch.id, 'A')
    const [withAns, without] = on.draft!.candidates
    expect(withAns!.options.map((o) => o.isOriginalCorrect)).toEqual([false, false, true])
    expect(without!.options.map((o) => o.isOriginalCorrect)).toEqual([true, false, false])
    expect(on.draft!.report.answerRule).toBe('A')
    const off = ctx.imports.setAnswerRule(v.batch.id, null)
    expect(off.draft!.candidates[1]!.options.some((o) => o.isOriginalCorrect)).toBe(false)
    expect(off.draft!.candidates[0]!.options[2]!.isOriginalCorrect).toBe(true)
    expect(() => ctx.imports.setAnswerRule(v.batch.id, 'abc')).toThrow()
  })

  it('divide le domande in un paniere per materia', () => {
    const ctx = setup()
    const p = ctx.service.createPaniere({ name: 'banca', subjectId: null, courseId: null, description: '' })
    const d = parseDocumentText([{ page: 1, lines: BANK }])
    const v = ctx.imports.start({
      paniereId: p.id, fileName: 'banca.pdf', fileKind: 'pdf', fileSha256: 's', fileSize: 1, candidates: d.candidates,
      report: { pageCount: 1, pagesWithoutText: [], notes: [], answerRule: 'A', sections: d.sections }, csv: null, archiveOriginal: false
    })
    const r = ctx.imports.commit(v.batch.id, { splitSections: true })
    expect(r.panieri.map((x) => [x.name, x.count])).toEqual([['Materia prima', 2], ['Materia seconda', 3]])
    // Il paniere creato per il file prende il nome della prima materia.
    expect(r.panieri[0]!.id).toBe(p.id)
    expect(ctx.service.getPaniere(p.id).name).toBe('Materia prima')
    expect(ctx.service.listQuestions({ paniereId: r.panieri[1]!.id }).length).toBe(3)
  })

  it('dopo la conferma ricorda quali risposte vengono dalla regola, per poterle togliere', async () => {
    const { SqliteVerificationStore } = await import('../src/db/verificationStore')
    const { questionsWithRuleAnswer } = await import('../src/core/import/ruleAnswers')
    const ctx = setup()
    const p = ctx.service.createPaniere({ name: 'banca', subjectId: null, courseId: null, description: '' })
    const d = parseDocumentText([{ page: 1, lines: BANK }])
    const v = ctx.imports.start({
      paniereId: p.id, fileName: 'banca.pdf', fileKind: 'pdf', fileSha256: 's', fileSize: 1, candidates: d.candidates,
      report: { pageCount: 1, pagesWithoutText: [], notes: [], answerRule: 'A', sections: d.sections }, csv: null, archiveOriginal: false
    })
    const r = ctx.imports.commit(v.batch.id)
    const store = new SqliteVerificationStore(ctx.db)
    const questions = r.questionIds.map((id) => ctx.repo.getQuestion(id)!)
    expect(store.getImportFlags(r.questionIds[0]!)).toContainEqual(expect.objectContaining({ code: 'answer_from_rule', option: 0 }))
    expect(questionsWithRuleAnswer(questions, (id) => store.getImportFlags(id))).toEqual(r.questionIds)
  })
})

describe('file delle lezioni', () => {
  it('sono in ordine alfabetico, con i numeri in ordine naturale', () => {
    const ctx = setup()
    const store = new SqliteLessonStore(ctx.db)
    const now = new Date().toISOString()
    store.insert({ id: 'l1', subjectId: ctx.ids.subject.id, title: 'L', notes: '', position: 0, createdAt: now, updatedAt: now } as never)
    for (const [i, name] of ['Lezione 10.pdf', 'appunti.docx', 'Lezione 2.pdf', 'Àtomo.txt'].entries()) {
      store.addFile({ id: `f${i}`, lessonId: 'l1', name, storedName: `s${i}`, sizeBytes: 1, addedAt: new Date(Date.now() + i).toISOString() }, now)
    }
    expect(store.get('l1')!.files.map((f) => f.name)).toEqual(['appunti.docx', 'Àtomo.txt', 'Lezione 2.pdf', 'Lezione 10.pdf'])
  })
})

describe('PDF a due colonne', () => {
  it('legge prima la colonna sinistra e poi la destra, con il titolo in cima', async () => {
    const { itemsToLines } = await import('../src/main/pdfText')
    const it = (str: string, x: number, y: number, w = 220) => ({ str, transform: [10, 0, 0, 10, x, y], width: w, height: 10 })
    const left = ['1. Prima domanda:', 'A) Uno.', 'B) Due.', '2. Seconda domanda:', 'A) Tre.', 'B) Quattro.', '3. Terza:', 'A) Cinque.']
    const right = ['4. Quarta domanda:', 'A) Sei.', 'B) Sette.', '5. Quinta:', 'A) Otto.', 'B) Nove.', 'C) Dieci.', 'D) Undici.']
    const items = [
      it('DIRITTO COSTITUZIONALE', 213, 800, 170),
      ...left.map((s, i) => it(s, 12, 770 - i * 14)),
      ...right.map((s, i) => it(s, 280, 770 - i * 14)),
      it('12 di 773', 270, 20, 40),
      // Filigrana diagonale larghissima, come nella banca dati vera.
      { str: 'BANCA DATI', transform: [77.59, 109.67, -109.67, 77.59, 97.52, 57.2], width: 824.2, height: 134.3 }
    ]
    expect(itemsToLines(items)).toEqual(['DIRITTO COSTITUZIONALE', ...left, ...right, '12 di 773'])
  })

  it('una pagina a una colonna resta com’era', async () => {
    const { itemsToLines } = await import('../src/main/pdfText')
    const lines = Array.from({ length: 20 }, (_, i) => `Riga ${i} di un testo che occupa tutta la larghezza della pagina`)
    const items = lines.map((s, i) => ({ str: s, transform: [10, 0, 0, 10, 40, 780 - i * 14], width: 500, height: 10 }))
    expect(itemsToLines(items)).toEqual(lines)
  })
})
