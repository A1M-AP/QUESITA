import { describe, expect, it } from 'vitest'
import { answerUserMessage, lacksAnswer, parseFoundAnswer, answerFlagMessage } from '../src/core/ai/answerFinder'
import { createAiAnswers } from '../src/main/aiAnswers'
import { UserFacingError } from '../src/core/errors'

const mc = (text: string, correct: number | null = null) => ({
  kind: 'multiple_choice' as const,
  text,
  options: ['Milano', 'Roma', 'Torino'].map((t, i) => ({ text: t, isOriginalCorrect: i === correct })),
  originalAnswerText: ''
})
const results = [
  { provider: 'wikipedia' as const, title: 'Roma', url: 'https://it.wikipedia.org/wiki/Roma', snippet: 'Roma è la capitale d’Italia' },
  { provider: 'wikipedia' as const, title: 'Milano', url: 'https://it.wikipedia.org/wiki/Milano', snippet: 'Milano è un comune' }
]

describe('risposte trovate dall’AI', () => {
  it('accetta solo lettere valide, fonti tra i risultati e una fiducia sufficiente', () => {
    const q = mc('Qual è la capitale d’Italia?')
    expect(lacksAnswer(q)).toBe(true)
    expect(lacksAnswer(mc('x', 1))).toBe(false)
    const msg = answerUserMessage(q, results)
    expect(msg).toContain('<dati>')
    expect(msg).toContain('"lettera": "B"')
    const ok = parseFoundAnswer('```json\n{"risposta":["B"],"fonti":[1,7],"fiducia":0.9,"motivazione":"Roma è la capitale."}\n```', q, results)
    expect(ok).toMatchObject({ correct: [1], confidence: 0.9 })
    // La fonte 7 non esiste tra i risultati: viene ignorata.
    expect(ok!.sources.map((s) => s.url)).toEqual(['https://it.wikipedia.org/wiki/Roma'])
    expect(answerFlagMessage(ok!)).toMatch(/fiducia 90%.*https:\/\/it\.wikipedia\.org\/wiki\/Roma/)
    expect(parseFoundAnswer('{"risposta":"B","fonti":[],"fiducia":0.8}', q, results)?.correct).toEqual([1])
    // Una fonte che non parla dell'opzione scelta non conta.
    expect(parseFoundAnswer('{"risposta":["B"],"fonti":[2],"fiducia":0.9}', q, results)?.sources).toEqual([])
    expect(parseFoundAnswer('{"risposta":["B"],"fonti":[1],"fiducia":0.6}', q, results)).toBeNull()
    expect(parseFoundAnswer('{"risposta":["D"],"fonti":[1],"fiducia":0.9}', q, results)).toBeNull()
    expect(parseFoundAnswer('{"risposta":["B"],"fonti":[1],"fiducia":0.3}', q, results)).toBeNull()
    expect(parseFoundAnswer('{"risposta":[],"fonti":[],"fiducia":0.9}', q, results)).toBeNull()
    expect(parseFoundAnswer('{"risposta":["A","B","C"],"fonti":[],"fiducia":0.9}', q, results)).toBeNull()
    expect(parseFoundAnswer('non so', q, results)).toBeNull()
    const open = { kind: 'open' as const, text: 'Che cos’è Roma?', options: [], originalAnswerText: '' }
    expect(parseFoundAnswer('{"risposta":"La capitale d’Italia.","fonti":[1],"fiducia":0.7}', open, results)?.text).toBe('La capitale d’Italia.')
  })

  it('il lavoro salva le risposte, segna la domanda, si ferma senza ricerca e si può annullare', async () => {
    const qs = [
      { ...mc('Qual è la capitale d’Italia?'), id: 'q1', paniereId: 'p' },
      { ...mc('Domanda difficile?'), id: 'q2', paniereId: 'p' },
      { ...mc('Già risposta?', 0), id: 'q3', paniereId: 'p' }
    ]
    const saved: Array<[string, number[]]> = []
    const flags: Array<[string, string]> = []
    let onSaved: string[] = []
    const ai = createAiAnswers({
      questions: () => qs as never,
      save: (q, a) => {
        saved.push([q.id, a.correct])
        const x = qs.find((y) => y.id === q.id)!
        x.options = x.options.map((o, i) => ({ ...o, isOriginalCorrect: a.correct.includes(i) }))
      },
      addFlag: (id, f) => flags.push([id, f.code]),
      search: async () => ({ results, errors: [] }),
      chat: async (_s, user) => ({
        text: user.includes('"domanda": "Qual') ? '{"risposta":["B"],"fonti":[1],"fiducia":0.95}' : '{"risposta":[],"fiducia":0.2}',
        scope: 'local',
        provider: 'AI integrata'
      }),
      onSaved: (ids) => (onSaved = ids),
      log: { info: () => undefined, error: () => undefined },
      pauseMs: 0,
      slowDownMs: 0
    })
    expect(ai.info('p')).toEqual({ missing: 2, perRun: 2 })
    ai.start('p')
    expect(() => ai.start('p')).toThrow(/già in corso/)
    while (ai.status().running) await new Promise((r) => setTimeout(r, 5))
    const st = ai.status()
    expect(st).toMatchObject({ total: 2, done: 2, found: 1, skipped: 1, provider: 'AI integrata' })
    expect(st.results[0]).toMatchObject({ questionId: 'q1', answer: 'B) Roma', sources: [{ url: 'https://it.wikipedia.org/wiki/Roma' }] })
    expect(saved).toEqual([['q1', [1]]])
    expect(flags).toEqual([['q1', 'answer_from_ai']])
    expect(onSaved).toEqual(['q1'])
    expect(ai.info('p').missing).toBe(1)

    // Ricerca non possibile (limite, offline): ci si ferma con il messaggio.
    const stop = createAiAnswers({
      questions: () => qs as never,
      save: () => undefined,
      addFlag: () => undefined,
      search: async () => {
        throw new UserFacingError('Limite giornaliero di ricerche raggiunto.', 'conflict')
      },
      chat: async () => null,
      onSaved: () => undefined,
      log: { info: () => undefined, error: () => undefined },
      pauseMs: 0,
      slowDownMs: 0
    })
    stop.start('p')
    while (stop.status().running) await new Promise((r) => setTimeout(r, 5))
    expect(stop.status()).toMatchObject({ done: 0, message: 'Limite giornaliero di ricerche raggiunto.' })

    // Annullamento.
    const slow = createAiAnswers({
      questions: () => qs as never,
      save: () => undefined,
      addFlag: () => undefined,
      search: async () => ({ results: [], errors: [] }),
      chat: (_s, _u, signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('annullata')))),
      onSaved: () => undefined,
      log: { info: () => undefined, error: () => undefined },
      pauseMs: 0,
      slowDownMs: 0
    })
    slow.start('p')
    slow.cancel()
    while (slow.status().running) await new Promise((r) => setTimeout(r, 5))
    expect(slow.status()).toMatchObject({ cancelled: true, found: 0 })
  })
})

describe('ricerca su Wikipedia', () => {
  it('header solo ASCII e nuovo tentativo con le parole chiave quando la frase intera non trova nulla', async () => {
    const { USER_AGENT, searchWikipedia, keywordQuery } = await import('../src/core/search/service')
    expect(USER_AGENT).toMatch(/^[\x20-\x7e]*$/)
    expect(keywordQuery('Quale funzione aziendale ha il compito di definire la politica per la sicurezza?')).toBe('funzione aziendale compito definire politica sicurezza')
    const seen: string[] = []
    const fake = (async (url: string, init: RequestInit) => {
      for (const v of Object.values(init.headers as Record<string, string>)) expect(v).toMatch(/^[\x20-\x7e]*$/)
      const q = new URL(url).searchParams.get('gsrsearch')!
      seen.push(q)
      const hit = q.split(' ').length <= 3
      return new Response(JSON.stringify(hit ? { query: { pages: [{ title: 'Altro', extract: 'x', index: 2 }, { title: 'Politica per la sicurezza', extract: 'La politica\n per la sicurezza', index: 1 }] } } : {}), { status: 200 })
    }) as unknown as typeof fetch
    const r = await searchWikipedia('Quale funzione aziendale ha il compito di definire la politica per la sicurezza?', 'it', fake, AbortSignal.timeout(5000))
    expect(seen).toHaveLength(2)
    expect(r[0]).toMatchObject({ title: 'Politica per la sicurezza', snippet: 'La politica per la sicurezza', url: 'https://it.wikipedia.org/wiki/Politica_per_la_sicurezza' })
  })
})

describe('parole chiave per la ricerca', () => {
  it('le sigle e i numeri hanno la precedenza', async () => {
    const { keywordQuery } = await import('../src/core/search/service')
    expect(keywordQuery('Nei sistemi OHSAS 18001 la direzione deve dimostrare il suo impegno mediante:', 3)).toBe('OHSAS 18001 dimostrare')
    expect(keywordQuery("Che cos'è l'E.M.A.S. ?", 3)).toBe('EMAS')
    expect(keywordQuery('Un SGA secondo la norma ISO 14001 prevede:', 3)).toBe('SGA ISO 14001')
  })
})

describe('parole chiave e fonti più severe', () => {
  it('il testo in maiuscolo non diventa sigla e una fonte deve contenere 2 parole dell’opzione', async () => {
    const { keywordQuery } = await import('../src/core/search/service')
    expect(keywordQuery('Quale definizione approssima meglio un SISTEMA DI GESTIONE?', 5)).not.toMatch(/\bDI\b/)
    expect(keywordQuery('Quale dei seguenti NON è un principio della qualità?', 5)).not.toMatch(/\bNON\b/)
    const q = { kind: 'multiple_choice' as const, text: 'Cos’è EMAS?', options: ['Un regolamento europeo volontario', 'Una città', 'Un wrestler'].map((t) => ({ text: t, isOriginalCorrect: false })), originalAnswerText: '' }
    const res = [
      { provider: 'wikipedia' as const, title: 'La Spezia', url: 'https://it.wikipedia.org/wiki/La_Spezia', snippet: 'comune europeo' },
      { provider: 'wikipedia' as const, title: 'EMAS', url: 'https://it.wikipedia.org/wiki/EMAS', snippet: 'regolamento europeo di adesione volontaria' }
    ]
    const one = parseFoundAnswer('{"risposta":["A"],"fonti":[1],"fiducia":0.95}', q, res)
    expect(one?.sources).toEqual([])
    expect(one?.confidence).toBe(0.6)
    const two = parseFoundAnswer('{"risposta":["A"],"fonti":[1,2],"fiducia":0.95}', q, res)
    expect(two?.sources.map((s) => s.title)).toEqual(['EMAS'])
    expect(two?.confidence).toBe(0.95)
  })
})

describe('fonti: parole della domanda e anteprime', () => {
  it('le parole già nella domanda non bastano a rendere pertinente una fonte', async () => {
    const { cutAtWord } = await import('../src/core/search/service')
    const q = { kind: 'multiple_choice' as const, text: 'Quale definizione approssima meglio un sistema di gestione?', options: ['Insieme di elementi correlati del sistema di gestione', 'Un canale televisivo standard', 'Un elenco'].map((t) => ({ text: t, isOriginalCorrect: false })), originalAnswerText: '' }
    const res = [{ provider: 'wikipedia' as const, title: 'Canali standard', url: 'https://it.wikipedia.org/wiki/Canali_standard', snippet: 'sistema di gestione dei canali, insieme di elementi' }]
    expect(parseFoundAnswer('{"risposta":["A"],"fonti":[1],"fiducia":0.9}', q, res)?.sources).toEqual([])
    expect(cutAtWord('Nel febbraio 2020 il regolamento', 20)).toBe('Nel febbraio 2020…')
    expect(cutAtWord('Breve.', 20)).toBe('Breve.')
  })
})
