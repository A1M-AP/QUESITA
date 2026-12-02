import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { openDatabase } from '../src/db/database'
import { SqliteRepository } from '../src/db/sqliteRepository'
import { SqliteVerificationStore } from '../src/db/verificationStore'
import { createService } from '../src/core/service'
import { createVerificationService } from '../src/core/verification/service'
import { basicVerifier } from '../src/core/verification/basicVerifier'
import { TemporaryVerificationError, type Verifier } from '../src/core/verification/types'
import { UserFacingError } from '../src/core/errors'
import { SqliteImportStore } from '../src/db/importStore'
import { createImportService } from '../src/core/import/service'
import { parseDocumentText } from '../src/core/import/textParser'
import { seed, tempDir } from './helpers'
import { MIGRATIONS } from '../src/db/migrations'

const cleanups: Array<() => void> = []
const track = (c: () => void) => cleanups.push(c)
// Su Windows una cartella con un database aperto non si può eliminare: si chiude tutto prima di pulire.
const openDbs: Array<{ close(): void }> = []
afterEach(() => {
  for (const db of openDbs.splice(0)) {
    try {
      db.close()
    } catch {
      // già chiuso dal test
    }
  }
  for (const c of cleanups.splice(0)) c()
})

function setup(verifiers: Verifier[] = [basicVerifier], opts: { paused?: boolean; file?: string } = {}) {
  let file = opts.file
  if (!file) {
    const t = tempDir()
    track(t.cleanup)
    file = join(t.dir, 'q.sqlite')
  }
  const { db } = openDatabase(file)
  openDbs.push(db)
  const repo = new SqliteRepository(db)
  let clock = new Date('2026-12-02T10:00:00Z')
  const store = new SqliteVerificationStore(db, () => clock.toISOString())
  const verification = createVerificationService(store, repo, {
    verifiers,
    isPaused: () => opts.paused ?? false,
    now: () => clock,
    maxAttempts: 3,
    retryBaseMs: 1000,
    timeoutMs: 200
  })
  const service = createService(repo, undefined, { onQuestionSaved: (id) => verification.enqueue(id, 'modifica') })
  const ids = seed(service)
  const mc = (answer: number | null, text = 'Quale è la capitale d’Italia?') =>
    service.createQuestion({
      paniereId: ids.paniere.id,
      kind: 'multiple_choice',
      text,
      originalAnswerText: '',
      notes: '',
      options: ['Milano', 'Roma', 'Napoli'].map((t, i) => ({ text: t, isOriginalCorrect: i === answer }))
    })
  const drain = async () => {
    let n = 0
    while (await verification.processNext()) n++
    return n
  }
  return {
    file,
    db,
    repo,
    service,
    verification,
    ids,
    mc,
    drain,
    advance: (ms: number) => (clock = new Date(clock.getTime() + ms))
  }
}

describe('coda di verifica', () => {
  it('accoda le domande nuove e senza AI non le dichiara mai verificate', async () => {
    const ctx = setup()
    const withAnswer = ctx.mc(1)
    const noAnswer = ctx.mc(null, 'Domanda senza risposta?')
    expect(ctx.verification.getForQuestion(withAnswer.id).state).toBe('pending')
    expect(await ctx.drain()).toBe(2)

    const a = ctx.verification.getForQuestion(withAnswer.id)
    expect(a.state).toBe('unverifiable')
    expect(a.current).toMatchObject({ outcome: 'unverifiable', mode: 'none', sources: [] })
    expect(a.current!.explanation).toContain('Nessun provider di verifica è configurato')
    // La risposta originale non viene toccata.
    expect(ctx.service.getQuestion(withAnswer.id).options[1]!.isOriginalCorrect).toBe(true)

    const b = ctx.verification.getForQuestion(noAnswer.id)
    expect(b.state).toBe('review')
    expect(b.current!.findings.map((f) => f.code)).toContain('no_answer')
    expect(ctx.service.listQuestions({ verificationState: 'review' }).map((q) => q.id)).toEqual([noAnswer.id])
  })

  it('non ripete la verifica se la domanda non cambia, e la ripete dopo una modifica conservando lo storico', async () => {
    const ctx = setup()
    const q = ctx.mc(1)
    await ctx.drain()
    expect(ctx.verification.enqueue(q.id, 'test')).toBe('unchanged')

    // Cambiano solo le note: nessuna nuova verifica.
    ctx.service.updateQuestion(q.id, {
      paniereId: q.paniereId,
      kind: 'multiple_choice',
      text: q.text,
      originalAnswerText: '',
      notes: 'nota',
      options: q.options.map((o) => ({ text: o.text, isOriginalCorrect: o.isOriginalCorrect }))
    })
    expect(await ctx.drain()).toBe(0)

    ctx.advance(1000)
    ctx.service.updateQuestion(q.id, {
      paniereId: q.paniereId,
      kind: 'multiple_choice',
      text: q.text,
      originalAnswerText: '',
      notes: 'nota',
      options: q.options.map((o, i) => ({ text: o.text, isOriginalCorrect: i === 2 }))
    })
    expect(ctx.verification.getForQuestion(q.id).stale).toBe(true)
    expect(await ctx.drain()).toBe(1)
    const v = ctx.verification.getForQuestion(q.id)
    expect(v.history).toHaveLength(2)
    expect(v.stale).toBe(false)

    // Richiesta esplicita: verifica di nuovo anche senza modifiche.
    ctx.verification.requestVerification(q.id)
    expect(await ctx.drain()).toBe(1)
    expect(ctx.verification.getForQuestion(q.id).history).toHaveLength(3)
  })

  it('ritenta gli errori temporanei con attese crescenti e poi si ferma', async () => {
    let calls = 0
    const flaky: Verifier = {
      id: 'flaky',
      label: 'Provider di prova',
      mode: 'cloud',
      availability: () => ({ available: true }),
      verify: async () => {
        calls++
        throw new TemporaryVerificationError('Rete non raggiungibile')
      }
    }
    const ctx = setup([flaky])
    const q = ctx.mc(1)
    expect(await ctx.drain()).toBe(1)
    expect(ctx.verification.getForQuestion(q.id).state).toBe('temp_error')
    expect(await ctx.drain()).toBe(0) // in attesa del prossimo tentativo
    ctx.advance(1000)
    expect(await ctx.drain()).toBe(1)
    ctx.advance(2000)
    expect(await ctx.drain()).toBe(1)
    ctx.advance(60_000)
    expect(await ctx.drain()).toBe(0)
    expect(calls).toBe(3)
    expect((await ctx.verification.summary()).failed).toBe(1)
    expect(ctx.verification.retryFailed()).toBe(1)
    expect((await ctx.verification.summary()).queued).toBe(1)
  })

  it('scarta un output non valido e non accetta una verifica "verificata" senza fonti', async () => {
    const bogus: Verifier = {
      id: 'bogus',
      label: 'Provider che inventa',
      mode: 'cloud',
      availability: () => ({ available: true }),
      verify: async () => ({ status: 'verified', outcome: 'confirmed', confidence: 0.99, explanation: 'Fidati.', sources: [] })
    }
    const ctx = setup([bogus])
    const q = ctx.mc(1)
    await ctx.drain()
    const v = ctx.verification.getForQuestion(q.id)
    expect(v.state).toBe('temp_error')
    expect(v.current).toBeNull()
    expect(v.job?.lastError).toContain('non valido')
  })

  it('va in timeout e usa il verificatore alternativo solo se disponibile', async () => {
    const slow: Verifier = {
      id: 'slow',
      label: 'Lento',
      mode: 'cloud',
      availability: () => ({ available: false, reason: 'nessuna chiave configurata' }),
      verify: () => new Promise(() => {})
    }
    const ctx = setup([slow, basicVerifier])
    const q = ctx.mc(1)
    await ctx.drain()
    expect(ctx.verification.getForQuestion(q.id).current!.mode).toBe('none')
    expect((await ctx.verification.summary()).activeVerifier?.id).toBe(basicVerifier.id)

    const hang: Verifier = { ...slow, availability: () => ({ available: true }) }
    const ctx2 = setup([hang])
    const q2 = ctx2.mc(1)
    await ctx2.drain()
    expect(ctx2.verification.getForQuestion(q2.id).job?.lastError).toBe('Tempo massimo superato')
  })

  it('riprende i lavori interrotti e accoda le domande mai verificate dopo il riavvio', async () => {
    const ctx = setup()
    const q = ctx.mc(1)
    // Simula un'interruzione durante la verifica.
    ctx.db.prepare("UPDATE verification_jobs SET status = 'running'").run()
    ctx.db.prepare("INSERT INTO questions (id, paniere_id, kind, text, created_at, updated_at) VALUES ('x', ?, 'open', 'Vecchia domanda', '2026-01-01', '2026-01-01')").run(ctx.ids.paniere.id)
    ctx.db.close()

    const again = setup([basicVerifier], { file: ctx.file })
    // seed() del secondo setup aggiunge un altro corso: irrilevante per la coda.
    const r = again.verification.recover()
    expect(r).toEqual({ requeued: 1, backfilled: 1 })
    await again.drain()
    expect(again.verification.getForQuestion(q.id).state).toBe('unverifiable')
    expect(again.verification.getForQuestion('x').state).toBe('review')
    again.db.close()
  })

  it('annulla i lavori in attesa riportando lo stato precedente', async () => {
    const ctx = setup()
    const q = ctx.mc(1)
    expect(ctx.verification.cancelQueued()).toBe(1)
    expect(ctx.verification.getForQuestion(q.id).state).toBe('none')
    expect(await ctx.drain()).toBe(0)
  })
})

describe('revisione manuale', () => {
  it('salva esito, spiegazione e fonti senza toccare la risposta originale', async () => {
    const ctx = setup()
    const q = ctx.mc(1)
    const v = ctx.verification.manualReview(q.id, {
      outcome: 'confirmed',
      explanation: 'Roma è capitale dal 1871.',
      sources: [{ kind: 'book', title: 'Manuale di storia', reference: 'cap. 3' }]
    })
    expect(v.state).toBe('verified')
    expect(v.current).toMatchObject({ mode: 'manual', outcome: 'confirmed', sources: [{ title: 'Manuale di storia' }] })
    // Il lavoro in coda viene annullato: la revisione dell'utente prevale.
    expect(await ctx.drain()).toBe(0)
    expect(ctx.verification.enqueue(q.id, 'x')).toBe('unchanged')
    expect(ctx.service.getQuestion(q.id).options[1]!.isOriginalCorrect).toBe(true)

    const ambiguous = ctx.verification.manualReview(q.id, { outcome: 'ambiguous', explanation: 'Dipende dal periodo.', suggestedAnswer: 'B' })
    expect(ambiguous.state).toBe('partial')
    expect(ambiguous.history).toHaveLength(2)
  })

  it('richiede una motivazione per un esito diverso da "non verificabile"', () => {
    const ctx = setup()
    const q = ctx.mc(1)
    expect(() => ctx.verification.manualReview(q.id, { outcome: 'likely_wrong' })).toThrow(UserFacingError)
    expect(ctx.verification.manualReview(q.id, { outcome: 'unverifiable' }).state).toBe('unverifiable')
  })
})

describe('importazione e verifica', () => {
  it('le domande importate entrano nella coda con le segnalazioni del documento', async () => {
    const ctx = setup()
    const imports = createImportService(new SqliteImportStore(ctx.db), ctx.repo, {
      onImported: (ids) => ctx.verification.enqueueMany(ids, 'importazione')
    })
    const candidates = parseDocumentText([
      {
        page: 1,
        lines: ['1. Prima domanda? DA VERIFICARE', 'a) uno', 'b) due', 'Risposta: A', '2. Seconda domanda?', 'a) tre', 'b) quattro', 'Risposta: B']
      }
    ]).candidates
    const v = imports.start({
      paniereId: ctx.ids.paniere.id,
      fileName: 'p.pdf',
      fileKind: 'pdf',
      fileSha256: 'x',
      fileSize: 1,
      candidates,
      report: { pageCount: 1, pagesWithoutText: [], notes: [] },
      csv: null,
      archiveOriginal: false
    })
    const r = imports.commit(v.batch.id)
    expect(r.questionIds).toHaveLength(2)
    await ctx.drain()
    const [first, second] = r.questionIds.map((id) => ctx.verification.getForQuestion(id))
    expect(first!.state).toBe('review')
    expect(first!.current!.outcome).toBe('ambiguous')
    expect(first!.current!.findings.map((f) => f.code)).toContain('flagged_in_source')
    expect(second!.state).toBe('unverifiable')
  })

  it('la migrazione v3 non tocca le domande esistenti', () => {
    const t = tempDir()
    track(t.cleanup)
    const file = join(t.dir, 'old.sqlite')
    const old = openDatabase(file, { migrations: MIGRATIONS.slice(0, 2) })
    old.db.exec(`INSERT INTO courses VALUES ('c','C','', '2026','2026'); INSERT INTO subjects VALUES ('s','c','S','','2026','2026');
      INSERT INTO panieri (id, subject_id, name, description, created_at, updated_at) VALUES ('p','s','P','','2026','2026');
      INSERT INTO questions (id, paniere_id, kind, text, original_answer_text, created_at, updated_at) VALUES ('q','p','open','Testo','Risposta','2026','2026');`)
    old.db.close()
    const now = openDatabase(file)
    openDbs.push(now.db)
    expect(now.previousVersion).toBe(2)
    const q = new SqliteRepository(now.db).getQuestion('q')!
    expect(q).toMatchObject({ text: 'Testo', originalAnswerText: 'Risposta', verificationState: 'none' })
    now.db.close()
  })
})
