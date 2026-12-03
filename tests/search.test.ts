import { describe, expect, it } from 'vitest'
import { createSearchService, plainText, searchQuery, searchSettings } from '../src/core/search/service'
import { UserFacingError } from '../src/core/errors'

function setup(over: Partial<ReturnType<typeof searchSettings.parse>> = {}, opts: { offline?: boolean; key?: string | null } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = []
  let count = 0
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> })
    if (url.includes('wikipedia.org')) {
      return new Response(JSON.stringify({ query: { search: [{ title: 'Codice civile', snippet: 'Il <span class="searchmatch">codice</span> &amp; altro' }] } }))
    }
    return new Response(
      JSON.stringify({
        web: {
          results: [
            { title: 'Pagina <strong>vera</strong>', url: 'https://example.org/a', description: 'Testo' },
            { title: 'Non sicura', url: 'http://example.org/b', description: '' }
          ]
        }
      })
    )
  }) as unknown as typeof fetch
  const settings = searchSettings.parse({ ...over })
  const service = createSearchService({
    settings: () => settings,
    offline: () => opts.offline ?? false,
    braveKey: () => (opts.key === undefined ? 'chiave-di-prova' : opts.key),
    fetch: fetchImpl,
    usage: { today: () => count, add: () => void count++ }
  })
  return { service, calls, count: () => count }
}

describe('ricerca fonti', () => {
  it('non cerca nulla se nessun servizio è attivo o se si è offline', async () => {
    await expect(setup().service.search('Che cos’è il codice civile?')).rejects.toThrow(/Attiva almeno/)
    await expect(setup({ wikipedia: true }, { offline: true }).service.search('Che cos’è il codice civile?')).rejects.toThrow(/offline/)
  })

  it('usa solo indirizzi https reali restituiti dai servizi', async () => {
    const s = setup({ wikipedia: true, brave: true })
    const r = await s.service.search('Che cos’è   il codice\ncivile?')
    expect(r.query).toBe('Che cos’è il codice civile?')
    expect(r.results).toEqual([
      { provider: 'wikipedia', title: 'Codice civile', url: 'https://it.wikipedia.org/wiki/Codice_civile', snippet: 'Il codice & altro' },
      { provider: 'brave', title: 'Pagina vera', url: 'https://example.org/a', snippet: 'Testo' }
    ])
    expect(s.calls.find((c) => c.url.includes('brave'))!.headers['x-subscription-token']).toBe('chiave-di-prova')
    expect(s.count()).toBe(1)
  })

  it('Brave senza chiave resta inattivo e il limite giornaliero blocca', async () => {
    const s = setup({ brave: true }, { key: null })
    expect(s.service.enabled()).toEqual([])
    const l = setup({ wikipedia: true, dailyLimit: 1 })
    await l.service.search('domanda di prova')
    await expect(l.service.search('domanda di prova')).rejects.toBeInstanceOf(UserFacingError)
  })

  it('pulisce testo e accorcia la ricerca', () => {
    expect(plainText('<b>a</b> &lt;b&gt; &quot;c&quot;')).toBe('a <b> "c"')
    expect(searchQuery('parola '.repeat(100)).length).toBeLessThanOrEqual(250)
  })
})
