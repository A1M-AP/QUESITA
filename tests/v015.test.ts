import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { joinWrappedLines, parseDocumentText, withoutAnswerRule } from '../src/core/import/textParser'
import { mergeSolutions } from '../src/core/import/solutions'

const page = (n: number, lines: string[]) => ({ page: n, lines })
const header = ['Set Domande: MATERIA DI PROVA', 'Docente: Nome Cognome']
const footer = (n: number) => `© Ateneo di prova - Data Stampa 01/01/2020 - ${n}/9`

describe('opzioni senza lettere che vanno a capo', () => {
  it('unisce la riga piena senza punto finale alla successiva in minuscolo', () => {
    const full = 'stabilire se il sistema di gestione è conforme a quanto pianificato e ai requisiti della norma di riferimento ed è'
    expect(joinWrappedLines([full, 'stato attuato e mantenuto aggiornato.', 'Nessuna delle precedenti'], 100)).toEqual([
      `${full} stato attuato e mantenuto aggiornato.`,
      'Nessuna delle precedenti'
    ])
    // Una riga piena che finisce con il punto, o seguita da una maiuscola, chiude l'opzione.
    expect(joinWrappedLines([`${full} fine.`, 'tutti gli altri'], 100)).toHaveLength(2)
    expect(joinWrappedLines([full, 'La seconda opzione'], 100)).toHaveLength(2)
  })

  it('in un paniere riconosce 4 opzioni anche quando le righe lunghe vanno a capo', () => {
    const wide = 'w'.repeat(150)
    const lines = [...header, 'Lezione 001']
    for (let q = 1; q <= 6; q++) {
      lines.push(`0${q}. Domanda numero ${q} del paniere di prova?`)
      lines.push(`prima parte dell'opzione A ${wide} che continua`, 'nella riga sotto.', 'Opzione B.', 'Opzione C.', 'Opzione D.')
    }
    const d = parseDocumentText([page(1, [...lines, footer(1)]), page(2, [...header, footer(2)]), page(3, [...header, footer(3)])])
    expect(d.candidates).toHaveLength(6)
    for (const c of d.candidates) expect(c.options.map((o) => o.text.slice(-10))).toEqual(['riga sotto.', 'Opzione B.', 'Opzione C.', 'Opzione D.'].map((s) => s.slice(-10)))
  })

  it('un numero da solo in mezzo alla pagina è un’opzione, non un numero di pagina', () => {
    const body = ['Lezione 011', '01. Quanti sono i livelli del modello?', '4', '2', '1', '3', '02. Seconda domanda?', 'Sì', 'No']
    const d = parseDocumentText([page(1, [...header, ...body, footer(1)]), page(2, [...header, footer(2)]), page(3, [...header, footer(3)])])
    expect(d.candidates[0]!.options.map((o) => o.text)).toEqual(['4', '2', '1', '3'])
  })
})

describe('file delle soluzioni con "DOMANDA NN"', () => {
  const sol = [
    'Manuale delle soluzioni',
    'Lezione Requisiti del sistema di gestione per la paniere pag. 5–7 · 2 chiuse · 1 aperte',
    'qualità',
    '002',
    'PARTE A – Domande a risposta multipla',
    'DOMANDA 01 A quale scopo servono gli strumenti di monitoraggio e pag. 5',
    'misurazione dei processi?',
    'A) Per il fatturato.',
    'B) ✓ Per dimostrare la capacità dei processi.',
    'C) Per il commercialista.',
    'SPIEGAZIONE: Servono a dimostrare la capacità dei processi.',
    'DOMANDA 02 Cosa confronta la matrice di Kraljic? pag. 5',
    'A) I punti norma.',
    'B) ✓ La complessità del mercato di fornitura e la rilevanza degli acquisti.',
    'SPIEGAZIONE: Classifica gli acquisti.',
    'PARTE B – Domande a risposta aperta',
    'DOMANDA 03 Elencate le fasi per implementare un sistema di gestione. pag. 6',
    'Le fasi sono:',
    '1. Impegno della direzione.',
    '2. Analisi iniziale.',
    'a) prima voce dell’elenco',
    'b) seconda voce dell’elenco'
  ]

  it('legge la lezione con il titolo su più righe, toglie "pag. N" e non spezza le risposte aperte', () => {
    const d = parseDocumentText([page(1, sol)])
    expect(d.candidates).toHaveLength(3)
    expect(d.candidates.map((c) => c.source.section)).toEqual(['Lezione 002', 'Lezione 002', 'Lezione 002'])
    expect(d.candidates[0]!.text).toBe('A quale scopo servono gli strumenti di monitoraggio e misurazione dei processi?')
    expect(d.candidates[0]!.options[1]!.isOriginalCorrect).toBe(true)
    expect(d.candidates[1]!.text).toBe('Cosa confronta la matrice di Kraljic?')
    const open = d.candidates[2]!
    expect(open.kind).toBe('open')
    expect(open.text).toBe('Elencate le fasi per implementare un sistema di gestione.')
    expect(open.originalAnswerText).toContain('1. Impegno della direzione.')
    expect(open.originalAnswerText).toContain('b) seconda voce')
  })

  it('usa la divisione in opzioni delle soluzioni quando il paniere non è chiaro', () => {
    const paniere = [
      'Lezione 002',
      // Domanda senza "?" né ":": nel paniere le opzioni restano attaccate al testo.
      '01. Il preposto in caso di violazione degli obblighi',
      'può essere sanzionato',
      'nessuna delle altre',
      'risponde solo il datore di lavoro'
    ]
    const solutions = [
      'Lezione 002',
      'DOMANDA 01 Il preposto in caso di violazione degli obblighi pag. 9',
      'A) può essere sanzionato',
      'B) nessuna delle altre',
      'C) ✓ risponde solo il datore di lavoro'
    ]
    const p = parseDocumentText([page(1, paniere)])
    expect(p.candidates[0]!.kind).toBe('open')
    const m = mergeSolutions(p.candidates, parseDocumentText([page(1, solutions)]).candidates)
    const c = m.candidates[0]!
    expect(c.kind).toBe('multiple_choice')
    expect(c.text).toBe('Il preposto in caso di violazione degli obblighi')
    expect(c.options.map((o) => o.isOriginalCorrect)).toEqual([false, false, true])
    expect(c.issues.some((i) => i.code === 'structure_from_solutions')).toBe(true)
    expect(m.stats.answered).toBe(1)
  })

  it('non cambia la divisione se le parole non coincidono', () => {
    const p = parseDocumentText([page(1, ['01. Domanda diversa', 'uno', 'due'])])
    const s = parseDocumentText([page(1, ['DOMANDA 01 Domanda diversa pag. 1', 'A) ✓ tre', 'B) quattro'])])
    expect(mergeSolutions(p.candidates, s.candidates).candidates[0]!.kind).toBe('open')
  })
})

describe('regola "risposta sempre esatta"', () => {
  it('withoutAnswerRule toglie le risposte assegnate dalla regola e la conserva come rilevata', () => {
    const lines = ['La risposta indicata con la lettera A è sempre quella esatta.', '1. Prima domanda?', 'A) Uno', 'B) Due', '2. Seconda domanda?', 'A) Tre', 'B) ✓ Quattro']
    const d = parseDocumentText([page(1, lines)])
    expect(d.answerRule).toBe('A')
    expect(d.candidates[0]!.answerSource).toBe('document_rule')
    const file = { candidates: d.candidates, report: { notes: [...d.notes], answerRule: d.answerRule, detectedAnswerRule: null as string | null } }
    const out = withoutAnswerRule(file)
    expect(out.report.answerRule).toBeNull()
    expect(out.report.detectedAnswerRule).toBe('A')
    expect(out.report.notes.some((n) => n.startsWith('Il documento dichiara che la risposta'))).toBe(false)
    expect(out.candidates[0]!.answerSource).toBe('none')
    expect(out.candidates[0]!.options.some((o) => o.isOriginalCorrect)).toBe(false)
    // Le risposte segnate nel documento restano.
    expect(out.candidates[1]!.answerSource).toBe('marked')
  })
})

describe('PDF: pagine corte a una colonna', () => {
  it('non scambia una pagina corta per due colonne e non perde i numeri delle domande', async () => {
    const { itemsToLines } = await import('../src/main/pdfText')
    const t = (str: string, x: number, y: number, w: number) => ({ str, transform: [8, 0, 0, 8, x, y], width: w, height: 8 })
    const items = [
      t('Set Domande:', 234, 822, 72),
      t('MATERIA DI PROVA', 309, 822, 249),
      t('AZIENDALE', 234, 810, 63),
      t('CORSO DI LAUREA', 234, 794, 278),
      t('Docente: Nome', 234, 778, 130),
      t('Lezione 025', 37, 734, 61),
      t('01.', 37, 717, 9),
      t('Quale fra i seguenti è una caratteristica obbligatoria della politica per la sicurezza?', 52, 717, 363),
      t('Sia documentata', 48, 702, 49),
      t('Sia documentata, attuata e mantenuta attiva', 48, 685, 129),
      t('Sia divulgata e attivata', 48, 669, 67),
      t('Nessuna delle risposte indicate', 48, 652, 91),
      t('02.', 37, 628, 9),
      t('Quale funzione aziendale ha il compito di definire la politica per la sicurezza?', 52, 628, 324),
      t("L'organo di vigilanza", 48, 612, 62),
      t('Il lavoratore', 48, 595, 36),
      t('I preposti', 48, 579, 28),
      t("L'alta Direzione", 48, 562, 48),
      t('© Ateneo - 32/54', 335, 10, 242)
    ]
    const lines = itemsToLines(items)
    expect(lines).toContain('01. Quale fra i seguenti è una caratteristica obbligatoria della politica per la sicurezza?')
    expect(lines).toContain('02. Quale funzione aziendale ha il compito di definire la politica per la sicurezza?')
    expect(lines.indexOf('Lezione 025')).toBeGreaterThan(lines.indexOf('Docente: Nome'))
  })
})

/** Attende che la condizione sia vera (al massimo 5 secondi), invece di un'attesa fissa. */
async function until(check: () => boolean | Promise<boolean>, ms = 5000): Promise<void> {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error('condizione non raggiunta in tempo')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('AI integrata: download', () => {
  it('riprende un download interrotto chiedendo solo la parte mancante, e lo segnala come ripristinabile', async () => {
    const { mkdtempSync, writeFileSync, rmSync, existsSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { createBuiltinAi, RECOMMENDED_MODELS } = await import('../src/main/builtinAi')
    const dir = mkdtempSync(join(tmpdir(), 'quesita-modelli-'))
    try {
      const rec = RECOMMENDED_MODELS[1]!
      writeFileSync(join(dir, `${rec.file}.part`), Buffer.from('GGUF000000'))
      const seen: Array<Record<string, string> | undefined> = []
      let fail = true
      const ai = createBuiltinAi({
        dir,
        selected: () => null,
        gpu: () => 'cpu',
        log: { info: () => undefined, error: () => undefined },
        fetch: (async (_url: string, init: RequestInit) => {
          seen.push(init.headers as Record<string, string> | undefined)
          if (fail) throw new Error('rete')
          return new Response(new Uint8Array([1, 2, 3]), { status: 206 })
        }) as unknown as typeof fetch
      })
      expect((await ai.status()).partials).toEqual([{ file: rec.file, bytes: 10 }])
      ai.startDownload(rec.id, () => undefined)
      await until(async () => Boolean((await ai.status()).download?.error))
      expect(seen[0]).toEqual({ Range: 'bytes=10-' })
      // Interrotto per un errore di rete: la parte scaricata resta.
      expect((await ai.status()).download?.error).toMatch(/riprendere/)
      expect(existsSync(join(dir, `${rec.file}.part`))).toBe(true)
      fail = false
      ai.startDownload(rec.id, () => undefined)
      await until(async () => seen.length > 1 && !existsSync(join(dir, `${rec.file}.part`)))
      expect(seen[1]).toEqual({ Range: 'bytes=10-' })
      // 13 byte non sono il file atteso: il file parziale viene scartato.
      expect(existsSync(join(dir, `${rec.file}.part`))).toBe(false)
      await ai.dispose()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('risposte assegnate dalla regola, dopo l’importazione', () => {
  it('trova solo le domande con la risposta presa dalla regola e non cambiate a mano', async () => {
    const { questionsWithRuleAnswer } = await import('../src/core/import/ruleAnswers')
    const q = (id: string, correct: number) => ({
      id,
      kind: 'multiple_choice' as const,
      options: [0, 1, 2].map((i) => ({ isOriginalCorrect: i === correct }))
    })
    const flags: Record<string, Array<{ code: string; message: string; option?: number }>> = {
      '1': [{ code: 'answer_from_rule', message: '', option: 0 }],
      '2': [{ code: 'answer_conflict', message: '' }],
      // Risposta cambiata a mano dopo l'importazione.
      '3': [{ code: 'answer_from_rule', message: '', option: 0 }]
    }
    const ids = questionsWithRuleAnswer([q('1', 0), q('2', 0), q('3', 2), q('4', 0)], (id) => flags[id] ?? [])
    expect(ids).toEqual(['1'])
  })
})

describe('AI locale in importazione', () => {
  const base = {
    key: 'k1',
    include: true,
    kind: 'open' as const,
    text: 'Quale è lo scopo della norma\nDefinire i requisiti del sistema\nGarantire la certificazione\nNessuna delle altre',
    options: [],
    originalAnswerText: '',
    notes: '',
    answerSource: 'none' as const,
    source: {},
    confidence: 1,
    issues: [],
    duplicate: null,
    edited: false
  }
  it('accetta solo una divisione con le stesse parole del file', async () => {
    const { applyAiRepair, needsAiRepair, repairUserMessage } = await import('../src/core/import/aiRepair')
    expect(needsAiRepair(base)).toBe(true)
    expect(repairUserMessage(base)).toContain('<testo>')
    const ok = applyAiRepair(
      base,
      'Ecco: {"tipo":"multipla","domanda":"Quale è lo scopo della norma","opzioni":["Definire i requisiti del sistema","Garantire la certificazione","Nessuna delle altre"]}'
    )
    expect(ok?.kind).toBe('multiple_choice')
    expect(ok?.options.map((o) => o.isOriginalCorrect)).toEqual([false, false, false])
    expect(ok?.issues.some((i) => i.code === 'structure_from_ai')).toBe(true)
    // Una parola cambiata o aggiunta: la proposta viene scartata.
    expect(applyAiRepair(base, '{"tipo":"multipla","domanda":"Quale è lo scopo della norma ISO","opzioni":["Definire i requisiti del sistema","Garantire la certificazione","Nessuna delle altre"]}')).toBeNull()
    expect(applyAiRepair(base, 'non è JSON')).toBeNull()
    // Una proposta che lascia tutto com'era, o con ancora troppe opzioni, non conta come sistemata.
    const mc = { ...base, kind: 'multiple_choice' as const, text: 'Chi fa le leggi?', options: ['Il Parlamento, composto dalla Camera e dal Senato della', 'Repubblica', 'Il Governo', 'I giudici', 'Il Presidente'].map((t) => ({ text: t, isOriginalCorrect: false })) }
    expect(needsAiRepair(mc)).toBe(true)
    expect(applyAiRepair(mc, JSON.stringify({ tipo: 'multipla', domanda: mc.text, opzioni: mc.options.map((o) => o.text) }))).toBeNull()
    const fixed = applyAiRepair(mc, JSON.stringify({ tipo: 'multipla', domanda: mc.text, opzioni: ['Il Parlamento, composto dalla Camera e dal Senato della Repubblica', 'Il Governo', 'I giudici', 'Il Presidente'] }))
    expect(fixed?.options).toHaveLength(4)
    expect(needsAiRepair({ ...mc, options: fixed!.options })).toBe(false)
    // Domande con una risposta già indicata o modificate a mano non si toccano.
    expect(needsAiRepair({ ...base, edited: true })).toBe(false)
  })
})

describe('PDF scansionati (OCR)', () => {
  it('legge le domande da una pagina senza testo selezionabile', async () => {
    const { readImportFile } = await import('../src/main/importFiles')
    const r = await readImportFile(fileURLToPath(new URL('./fixtures/scansione-ocr.pdf', import.meta.url)))
    expect(r.candidates.map((c) => c.text)).toEqual([
      'Qual è la capitale d’Italia?'.replace('’', "'"),
      'Quanti giorni ha una settimana?',
      'Di che colore è il cielo sereno?'
    ])
    expect(r.candidates[0]!.options.map((o) => o.text)).toEqual(['Milano', 'Roma', 'Torino'])
    expect(r.candidates[0]!.confidence).toBeLessThanOrEqual(0.6)
    expect(r.report.notes.some((n) => n.includes('OCR'))).toBe(true)
  }, 120_000)
})

describe('AI integrata: errori di caricamento', () => {
  it('mostra la causa vera invece di "memoria insufficiente"', async () => {
    const { loadErrorMessage } = await import('../src/main/builtinAi')
    expect(loadErrorMessage(new Error('ENOENT, node_modules\\node-llama-cpp\\llama\\binariesGithubRelease.json not found'))).toMatch(/manca un file/)
    expect(loadErrorMessage(new Error('failed to allocate VRAM buffer'))).toMatch(/memoria insufficiente/)
    expect(loadErrorMessage(new Error('formato sconosciuto'))).toBe('Il modello non si è caricato: formato sconosciuto')
  })
})

describe('transazioni annidate', () => {
  it('una transazione dentro un’altra usa un savepoint e un errore annulla tutto', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const { transaction } = await import('../src/db/database')
    const db = new DatabaseSync(':memory:')
    db.exec('CREATE TABLE t (x INTEGER)')
    transaction(db as never, () => {
      db.exec('INSERT INTO t VALUES (1)')
      transaction(db as never, () => db.exec('INSERT INTO t VALUES (2)'))
    })
    expect(() =>
      transaction(db as never, () => {
        db.exec('INSERT INTO t VALUES (3)')
        transaction(db as never, () => {
          throw new Error('no')
        })
      })
    ).toThrow('no')
    expect(db.prepare('SELECT COUNT(*) AS n FROM t').get()).toEqual({ n: 2 })
    db.close()
  })
})

describe('layout del PDF: elenchi dentro le opzioni e tabelle nelle risposte', () => {
  const Q = 'f6'
  const O = 'f1'
  const page = (rows: Array<[string, number, string]>) => [{ page: 1, lines: rows.map((r) => r[0]), meta: rows.map((r) => ({ text: r[0], x: r[1], font: r[2] })) }]
  it('le lettere a) b) ripetute dentro le opzioni non diventano opzioni', () => {
    const d = parseDocumentText(
      page([
        ['Lezione 001', 37, Q],
        ['01. La direzione deve dimostrare il suo impegno mediante:', 37, Q],
        ['a) la disponibilità di risorse', 48, O],
        ['b) la definizione dei ruoli', 37, O],
        ['a) la disponibilità di risorse', 48, O],
        ['b) la definizione dei ruoli', 37, O],
        ['c) la documentazione', 37, O],
        ['a) la definizione dei ruoli', 48, O],
        ['Nessuna delle risposte indicate', 48, O],
        ['02. Seconda domanda?', 37, Q],
        ['Uno', 48, O],
        ['Due', 48, O]
      ]) as never
    )
    const c = d.candidates[0]!
    expect(c.text).toBe('La direzione deve dimostrare il suo impegno mediante:')
    expect(c.options.map((o) => o.text)).toEqual([
      'a) la disponibilità di risorse b) la definizione dei ruoli',
      'a) la disponibilità di risorse b) la definizione dei ruoli c) la documentazione',
      'a) la definizione dei ruoli',
      'Nessuna delle risposte indicate'
    ])
  })
  it('l’intestazione di una tabella in grassetto resta nella risposta aperta', () => {
    const d = parseDocumentText(
      page([
        ['Lezione 001', 37, Q],
        ['Parte B – domande a risposta aperta', 37, Q],
        ['01. Confronta le classi SVC e LinearSVC. Quali sono le differenze in termini di', 37, Q],
        ['scalabilità?', 37, Q],
        ['SVC LinearSVC', 37, Q],
        ['Libreria libsvm liblinear', 37, O]
      ]) as never
    )
    const c = d.candidates[0]!
    expect(c.text).toMatch(/scalabilità\?$/)
    expect(c.originalAnswerText).toMatch(/^SVC LinearSVC/)
  })
})

describe('righe che sembrano "Risposta:" ma non lo sono', () => {
  it('codice "r = …" e testo "soluzione. …" restano nella risposta aperta', () => {
    const rows: Array<[number, string, string]> = [
      [57, 'f2', 'PARTE B – Domande a risposta aperta'],
      [57, 'f5', 'DOMANDA 01 Spiega il concetto di composizione di oggetti.'],
      [59, 'f4', 'La composizione modella relazioni "ha-un":'],
      [69, 'f11', 'class Rettangolo: pass'],
      [69, 'f11', 'r = Rettangolo()'],
      [57, 'f5', 'DOMANDA 02 Che cosa sono i vettori di supporto?'],
      [59, 'f4', 'Rimuovere un punto che non è vettore di supporto non modifica affatto la'],
      [59, 'f4', 'soluzione. I vettori di supporto definiscono il modello.'],
      [57, 'f5', 'DOMANDA 03 Domanda con etichetta?'],
      [59, 'f4', 'Risposta: sì']
    ]
    const d = parseDocumentText([{ page: 1, lines: rows.map((r) => r[2]), meta: rows.map((r) => ({ x: r[0], font: r[1] })) }] as never)
    expect(d.candidates.map((c) => c.text)).toEqual([
      'Spiega il concetto di composizione di oggetti.',
      'Che cosa sono i vettori di supporto?',
      'Domanda con etichetta?'
    ])
    expect(d.candidates[0]!.originalAnswerText).toMatch(/r = Rettangolo\(\)$/)
    expect(d.candidates[1]!.originalAnswerText).toMatch(/^Rimuovere.*soluzione\. I vettori/s)
    expect(d.candidates[2]!.originalAnswerText).toBe('sì')
  })
})
