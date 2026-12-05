/**
 * Ricerca di fonti sul web con servizi gratuiti, per aiutare l'utente nella revisione delle risposte.
 * - Wikipedia: senza chiave (API pubblica di MediaWiki);
 * - Brave Search: chiave personale dell'utente (piano gratuito con crediti mensili).
 *
 * I risultati sono solo quelli restituiti dai servizi: titolo, indirizzo e anteprima reali, mai generati.
 * Nessuna ricerca parte da sola: la avvia l'utente, e solo se ha attivato il servizio (che vale come consenso).
 */
import { z } from 'zod'
import { UserFacingError } from '../errors'

export const SEARCH_PROVIDERS = ['wikipedia', 'brave'] as const
export type SearchProviderId = (typeof SEARCH_PROVIDERS)[number]

export const SEARCH_PROVIDER_INFO: Record<SearchProviderId, { name: string; needsKey: boolean; host: string; note: string }> = {
  wikipedia: {
    name: 'Wikipedia',
    needsKey: false,
    host: 'wikipedia.org',
    note: 'Gratuito, senza chiave. Cerca nelle voci dell’enciclopedia nella lingua scelta.'
  },
  brave: {
    name: 'Brave Search',
    needsKey: true,
    host: 'api.search.brave.com',
    note: 'Ricerca su tutto il web. Serve una chiave personale: il piano gratuito include crediti mensili (verifica le condizioni attuali sul sito).'
  }
}

export const searchSettings = z.object({
  wikipedia: z.boolean().default(false),
  wikipediaLang: z
    .string()
    .regex(/^[a-z]{2,3}$/, 'Codice lingua di 2 o 3 lettere (es. it, en)')
    .default('it'),
  brave: z.boolean().default(false),
  /** Ricerche al giorno, per tutti i servizi insieme. */
  dailyLimit: z.number().int().min(1).max(1000).default(50)
})
export type SearchSettings = z.output<typeof searchSettings>

export interface SearchResult {
  provider: SearchProviderId
  title: string
  url: string
  snippet: string
}

// Solo caratteri ASCII: i valori degli header HTTP non possono contenere lettere accentate o apostrofi tipografici.
export const USER_AGENT = 'QUESITA/desktop (study app; search started by the user)'

/** Testo semplice da un'anteprima HTML (i servizi evidenziano i termini con tag). */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Testo della ricerca: la domanda accorciata, senza a capo. */
export function searchQuery(text: string, max = 250): string {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}`
}

const httpsUrl = (u: unknown): string | null => {
  if (typeof u !== 'string') return null
  try {
    const url = new URL(u)
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null
  } catch {
    return null
  }
}

async function getJson(fetchImpl: typeof fetch, url: string, headers: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  let res: Response
  try {
    res = await fetchImpl(url, { headers: { accept: 'application/json', ...headers }, signal, redirect: 'error' })
  } catch {
    if (signal.aborted) throw new UserFacingError('Ricerca annullata o troppo lenta.', 'conflict')
    throw new UserFacingError('Impossibile raggiungere il servizio di ricerca: controlla la connessione.', 'conflict')
  }
  if (!res.ok) {
    void res.body?.cancel().catch(() => undefined)
    if (res.status === 401 || res.status === 403)
      throw new UserFacingError('Chiave di ricerca rifiutata: controllala nelle impostazioni.', 'conflict')
    if (res.status === 429) throw new UserFacingError('Limite di ricerche del servizio raggiunto: riprova più tardi.', 'conflict')
    throw new UserFacingError(`Il servizio di ricerca ha risposto con un errore (${res.status}).`, 'conflict')
  }
  try {
    return await res.json()
  } catch {
    throw new UserFacingError('Risposta del servizio di ricerca non leggibile.', 'conflict')
  }
}

const STOP_WORDS = new Set(
  'il lo la i gli le un uno una di del dello della dei degli delle da dal dallo dalla dai dagli dalle a al allo alla ai agli alle in nel nello nella nei negli nelle con su sul sullo sulla sui sugli sulle per tra fra e ed o od che chi cui non si è sono come quale quali quando dove cosa perché più meno anche ma se essere viene vengono deve devono può possono questo questa questi queste quello quella sua suo loro tutti tutte seguenti seguente'.split(
    ' '
  )
)

/** Parole chiave della domanda: la ricerca di Wikipedia richiede tutte le parole, quindi una frase intera spesso non trova nulla. */
export function keywordQuery(text: string, max = 6): string {
  const tokens = text
    .replace(/[^\p{L}\p{N}\s'.-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[\p{L}]+'/u, '').replace(/^[.'-]+|[.'-]+$/g, ''))
    .filter(Boolean)
  // Sigle e termini tecnici (OHSAS, 18001, E.M.A.S., ISO) valgono più delle parole comuni.
  // Testo scritto tutto in maiuscolo (es. "SISTEMA DI GESTIONE"): le parole non sono sigle.
  const upper = tokens.filter((w) => /^[\p{Lu}.]+$/u.test(w) && /\p{L}/u.test(w)).length
  const shouting = upper >= 3 && upper / tokens.length > 0.5
  const technical = (w: string) => {
    if (/\d/.test(w)) return true
    if (shouting || !/^[\p{Lu}.]{2,}$/u.test(w)) return false
    const bare = w.replace(/\./g, '')
    return !STOP_WORDS.has(bare.toLowerCase()) && (bare.length >= 3 || w.includes('.'))
  }
  const score = (w: string) => (technical(w) ? 100 : 0) + w.length
  const seen = new Set<string>()
  const unique: string[] = []
  for (const t of tokens) {
    const w = technical(t) ? t.replace(/\./g, '') : t.toLowerCase()
    const k = w.toLowerCase()
    if ((!technical(t) && (w.length <= 2 || STOP_WORDS.has(k))) || seen.has(k)) continue
    seen.add(k)
    unique.push(w)
  }
  // L'ordine originale si conserva.
  const keep = new Set([...unique].sort((x, y) => score(y) - score(x)).slice(0, max))
  return unique.filter((w) => keep.has(w)).join(' ')
}

export async function searchWikipedia(query: string, lang: string, fetchImpl: typeof fetch, signal: AbortSignal): Promise<SearchResult[]> {
  // La frase intera porta spesso risultati fuori tema: si cercano le parole chiave, poi le 3 più significative.
  const tries = [...new Set([keywordQuery(query, 5), keywordQuery(query, 3)].filter((q) => q.length >= 3))]
  if (tries.length === 0) tries.push(query)
  let out: SearchResult[] = []
  for (const [i, q] of tries.entries()) {
    if (i > 0) await pause(1000, signal)
    out = await wikipediaQuery(q, lang, fetchImpl, signal)
    if (out.length > 0) break
  }
  return out
}

/** Taglia alla fine di una frase o di una parola intera, con i puntini se il testo continua. */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentence = cut.lastIndexOf('. ')
  return sentence > max * 0.6 ? cut.slice(0, sentence + 1) : `${cut.replace(/\s+\S*$/, '')}…`
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

async function wikipediaQuery(query: string, lang: string, fetchImpl: typeof fetch, signal: AbortSignal): Promise<SearchResult[]> {
  const base = `https://${lang}.wikipedia.org`
  // Una sola richiesta: ricerca più l'introduzione in testo semplice di ogni pagina trovata (più utile dell'anteprima).
  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: query,
    gsrlimit: '5',
    prop: 'extracts',
    exintro: '1',
    explaintext: '1',
    exchars: '1200',
    exlimit: '5',
    format: 'json',
    formatversion: '2',
    utf8: '1'
  })
  const url = `${base}/w/api.php?${params}`
  const headers = { 'user-agent': USER_AGENT, 'api-user-agent': USER_AGENT }
  let raw: unknown
  try {
    raw = await getJson(fetchImpl, url, headers, signal)
  } catch (e) {
    // Troppe richieste: si aspetta un momento e si riprova una volta.
    if (!(e instanceof UserFacingError) || !/Limite di ricerche/.test(e.message)) throw e
    await pause(2500, signal)
    raw = await getJson(fetchImpl, url, headers, signal)
  }
  const body = raw as { query?: { pages?: Array<{ title?: unknown; extract?: unknown; index?: unknown }> } }
  const list = Array.isArray(body?.query?.pages) ? [...body.query.pages] : []
  list.sort((x, y) => (typeof x.index === 'number' ? x.index : 99) - (typeof y.index === 'number' ? y.index : 99))
  return list.flatMap((r) => {
    if (typeof r.title !== 'string' || !r.title) return []
    return [
      {
        provider: 'wikipedia' as const,
        title: r.title.slice(0, 300),
        url: `${base}/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
        snippet: cutAtWord(typeof r.extract === 'string' ? r.extract.replace(/\s+/g, ' ').trim() : '', 1200)
      }
    ]
  })
}

export async function searchBrave(query: string, key: string, fetchImpl: typeof fetch, signal: AbortSignal): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q: query, count: '6', search_lang: 'it' })
  const body = (await getJson(
    fetchImpl,
    `https://api.search.brave.com/res/v1/web/search?${params}`,
    { 'x-subscription-token': key },
    signal
  )) as {
    web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown }> }
  }
  const list = Array.isArray(body?.web?.results) ? body.web.results : []
  return list.flatMap((r) => {
    const url = httpsUrl(r.url)
    if (!url || typeof r.title !== 'string') return []
    return [
      {
        provider: 'brave' as const,
        title: plainText(r.title).slice(0, 300),
        url,
        snippet: plainText(typeof r.description === 'string' ? r.description : '').slice(0, 500)
      }
    ]
  })
}

export interface SearchDeps {
  settings: () => SearchSettings
  offline: () => boolean
  braveKey: () => string | null
  fetch?: typeof fetch
  /** Contatore giornaliero delle ricerche (persistente). */
  usage: { today(): number; add(): void }
  timeoutMs?: number
}

export function createSearchService(deps: SearchDeps) {
  const enabled = (): SearchProviderId[] => {
    const s = deps.settings()
    return SEARCH_PROVIDERS.filter((p) => s[p] && (p !== 'brave' || !!deps.braveKey()))
  }
  return {
    enabled,
    async search(text: unknown): Promise<{ query: string; results: SearchResult[]; errors: string[] }> {
      const query = searchQuery(typeof text === 'string' ? text : '')
      if (query.length < 3) throw new UserFacingError('Testo troppo corto per una ricerca.', 'validation')
      if (deps.offline()) throw new UserFacingError('Modalità offline attiva: la ricerca sul web è disattivata.', 'conflict')
      const providers = enabled()
      if (providers.length === 0)
        throw new UserFacingError('Attiva almeno un servizio di ricerca in Impostazioni › Ricerca fonti.', 'conflict')
      const s = deps.settings()
      if (deps.usage.today() >= s.dailyLimit)
        throw new UserFacingError('Limite giornaliero di ricerche raggiunto: riprova domani o alzalo nelle impostazioni.', 'conflict')
      deps.usage.add()
      const f = deps.fetch ?? fetch
      const settled = await Promise.allSettled(
        providers.map((p) => {
          const signal = AbortSignal.timeout(deps.timeoutMs ?? 15_000)
          return p === 'wikipedia'
            ? searchWikipedia(query, s.wikipediaLang, f, signal)
            : searchBrave(query, deps.braveKey() ?? '', f, signal)
        })
      )
      const results: SearchResult[] = []
      const errors: string[] = []
      settled.forEach((r, i) => {
        if (r.status === 'fulfilled') results.push(...r.value)
        else
          errors.push(
            `${SEARCH_PROVIDER_INFO[providers[i]!].name}: ${r.reason instanceof UserFacingError ? r.reason.message : 'errore imprevisto'}`
          )
      })
      return { query, results, errors }
    }
  }
}

export type SearchService = ReturnType<typeof createSearchService>
