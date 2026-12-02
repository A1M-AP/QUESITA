import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { openService, seed, tempDir } from './helpers'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteImportStore } from '../src/db/importStore'
import { createImportService } from '../src/core/import/service'
import { analyzeCsv, csvToCandidates } from '../src/core/import/csv'
import { parseDocumentText } from '../src/core/import/textParser'
import { extractPdfText } from '../src/main/pdfText'
import { openDatabase } from '../src/db/database'
import { UserFacingError } from '../src/core/errors'
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from '../src/db/migrations'

let cleanup: () => void = () => {}
afterEach(() => cleanup())

function setup() {
  const t = tempDir()
  cleanup = t.cleanup
  const file = join(t.dir, 'q.sqlite')
  const s = openService(file)
  const imports = createImportService(new SqliteImportStore(s.db), new SqliteRepository(s.db))
  return { file, ...s, imports, ids: seed(s.service) }
}

const CSV = 'Domanda;A;B;C;Risposta\nCapitale d’Italia?;Milano;Roma;Napoli;B\nDefinisci il dolo;;;;Volontà\nSenza risposta?;x;y;;\n'

function startCsv(ctx: ReturnType<typeof setup>, text = CSV) {
  const csv = analyzeCsv(text)
  return ctx.imports.start({
    paniereId: ctx.ids.paniere.id,
    fileName: 'paniere.csv',
    fileKind: 'csv',
    fileSha256: 'abc',
    fileSize: text.length,
    candidates: csvToCandidates(csv),
    report: { pageCount: 0, pagesWithoutText: [], notes: [] },
    csv,
    archiveOriginal: false
  })
}

describe('importazione', () => {
  it('crea una bozza, la ritrova dopo il riavvio e la importa con provenienza', () => {
    const ctx = setup()
    const v = startCsv(ctx)
    expect(v.draft!.candidates).toHaveLength(3)
    ctx.db.close()

    // "Riavvio": la bozza è ancora lì.
    const again = openService(ctx.file)
    const imports = createImportService(new SqliteImportStore(again.db), new SqliteRepository(again.db))
    const drafts = imports.listDrafts()
    expect(drafts).toHaveLength(1)
    expect(drafts[0]!.path.paniere).toBe('Paniere 2026')

    const result = imports.commit(v.batch.id)
    expect(result.summary).toEqual({ imported: 3, excluded: 0, duplicatesSkipped: 0, withoutAnswer: 1 })
    const list = again.service.listQuestions({ paniereId: ctx.ids.paniere.id })
    expect(list.every((q) => q.origin === 'csv')).toBe(true)
    const q = again.service.getQuestion(list.find((x) => x.text.startsWith('Capitale'))!.id)
    expect(q.importInfo).toMatchObject({ fileName: 'paniere.csv', ref: 'riga 2', extractedAnswer: 'B' })
    expect(imports.listDrafts()).toEqual([])
    expect(() => imports.commit(v.batch.id)).toThrow('già stata completata')
    again.db.close()
  })

  it('conserva la risposta trovata nel file anche se l’utente la corregge in anteprima', () => {
    const ctx = setup()
    const v = startCsv(ctx)
    const edits = v.draft!.candidates.map((c) => ({
      key: c.key,
      include: true,
      kind: c.kind,
      text: c.text,
      options: c.text.startsWith('Capitale')
        ? c.options.map((o, i) => ({ ...o, isOriginalCorrect: i === 2 }))
        : c.options,
      originalAnswerText: c.originalAnswerText,
      notes: c.notes,
      duplicateAction: null,
      edited: c.text.startsWith('Capitale')
    }))
    ctx.imports.update(v.batch.id, edits)
    ctx.imports.commit(v.batch.id)
    const id = ctx.service.listQuestions({ search: 'Capitale' })[0]!.id
    const q = ctx.service.getQuestion(id)
    expect(q.options.findIndex((o) => o.isOriginalCorrect)).toBe(2)
    expect(q.importInfo!.extractedAnswer).toBe('B')
    ctx.db.close()
  })

  it('blocca la conferma se una domanda inclusa ha errori, e permette di escluderla', () => {
    const ctx = setup()
    const v = startCsv(ctx, 'Domanda;A;B;Risposta\nD1?;x;y;F\nD2?;x;y;A\n')
    const bad = v.draft!.candidates[0]!
    expect(bad.issues.some((i) => i.severity === 'error')).toBe(true)
    expect(() => ctx.imports.commit(v.batch.id)).toThrow(UserFacingError)
    expect(ctx.service.dashboard().counts.questions).toBe(0)

    const edits = v.draft!.candidates.map((c) => ({
      key: c.key,
      include: c.key !== bad.key,
      kind: c.kind,
      text: c.text,
      options: c.options,
      originalAnswerText: c.originalAnswerText,
      notes: c.notes,
      duplicateAction: null,
      edited: false
    }))
    ctx.imports.update(v.batch.id, edits)
    expect(ctx.imports.commit(v.batch.id).summary.imported).toBe(1)
    ctx.db.close()
  })

  it('non duplica domande già presenti, salvo scelta esplicita', () => {
    const ctx = setup()
    ctx.service.createQuestion({
      paniereId: ctx.ids.paniere.id,
      kind: 'multiple_choice',
      text: 'Capitale d’Italia?',
      options: [{ text: 'Milano' }, { text: 'Roma', isOriginalCorrect: true }, { text: 'Napoli' }]
    })
    const v = startCsv(ctx)
    const dup = v.draft!.candidates.find((c) => c.duplicate)!
    expect(dup.duplicate).toMatchObject({ sameAnswer: true, action: 'skip', existingAnswer: 'B' })
    expect(dup.include).toBe(false)
    const r = ctx.imports.commit(v.batch.id)
    expect(r.summary.duplicatesSkipped).toBe(1)
    expect(ctx.service.listQuestions({ search: 'Capitale' })).toHaveLength(1)
    ctx.db.close()
  })

  it('annulla una bozza senza salvare nulla', () => {
    const ctx = setup()
    const v = startCsv(ctx)
    ctx.imports.cancel(v.batch.id)
    expect(ctx.imports.listDrafts()).toEqual([])
    expect(ctx.service.dashboard().counts.questions).toBe(0)
    ctx.db.close()
  })

  it('importa il PDF di esempio con pagina e numero della domanda', async () => {
    const ctx = setup()
    const data = new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'paniere-esempio.pdf')))
    const pdf = await extractPdfText(data)
    const doc = parseDocumentText(pdf.pages)
    const v = ctx.imports.start({
      paniereId: ctx.ids.paniere.id,
      fileName: 'paniere-esempio.pdf',
      fileKind: 'pdf',
      fileSha256: 'x',
      fileSize: data.length,
      candidates: doc.candidates,
      report: { pageCount: pdf.pageCount, pagesWithoutText: [], notes: doc.notes },
      csv: null,
      archiveOriginal: false
    })
    ctx.imports.commit(v.batch.id)
    const id = ctx.service.listQuestions({ search: 'codice civile vigente' })[0]!.id
    expect(ctx.service.getQuestion(id).importInfo).toMatchObject({ ref: 'pag. 2, domanda 4', extractedAnswer: 'B' })
    ctx.db.close()
  })

  it('migra un database v1 esistente all’ultima versione senza perdere dati', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const file = join(t.dir, 'q.sqlite')
    const v1 = openDatabase(file, { migrations: MIGRATIONS.slice(0, 1) })
    v1.db.prepare("INSERT INTO courses (id, name, created_at, updated_at) VALUES ('c', 'Corso', 'x', 'x')").run()
    v1.db.close()
    const r = openDatabase(file)
    expect(r.previousVersion).toBe(1)
    expect(r.currentVersion).toBe(LATEST_SCHEMA_VERSION)
    expect(r.preMigrationBackup).not.toBeNull()
    expect((r.db.prepare('SELECT COUNT(*) n FROM courses').get() as { n: number }).n).toBe(1)
    r.db.close()
  })
})
