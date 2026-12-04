/**
 * Verificatore AI cloud: usa i provider configurati dall'utente, nell'ordine indicato, rispettando
 * consenso, chiavi, connessione e limite giornaliero. Nessun dato parte se una di queste condizioni manca.
 */
import { isLocalUrl, LOCAL_SERVICES, usesCloudAi, usesLocalAi, type AiProvider, type AppSettings } from '../settings'
import {
  TemporaryVerificationError,
  VerifierFailure,
  type VerificationInput,
  type Verifier,
  type VerifierAvailability,
  type VerifierOutput
} from '../verification/types'
import { AiCallError, createChat, errorForStatus, type ChatFn } from './adapters'
import { buildUserMessage, ESTIMATED_TOKENS_PER_REQUEST, refusalOutput, SYSTEM_PROMPT, toVerifierOutput } from './prompt'

export const CLOUD_VERIFIER_ID = 'ai-cloud'
export const LOCAL_VERIFIER_ID = 'ai-locale'

/** Archivio delle chiavi: il valore non esce mai dal processo principale. */
export interface SecretStore {
  /** Cifratura disponibile sul sistema; se no, le chiavi non possono essere salvate. */
  status(): { available: boolean; reason?: string }
  has(id: string): boolean
  /** Ultimi caratteri, per riconoscere la chiave senza mostrarla. */
  hint(id: string): string | null
  get(id: string): string | null
  set(id: string, value: string): void
  delete(id: string): void
}

export interface UsageDelta {
  requests: number
  inputTokens: number
  outputTokens: number
  errors: number
}

export interface UsageRow extends UsageDelta {
  day: string
  providerId: string
}

export interface UsageStore {
  record(day: string, providerId: string, delta: UsageDelta): void
  /** Richieste del giorno, eventualmente solo per alcuni provider. */
  requestsOn(day: string, providerIds?: string[]): number
  list(sinceDay: string): UsageRow[]
}

export interface CloudDeps {
  settings: () => AppSettings
  secrets: SecretStore
  usage: UsageStore
  isOnline: () => boolean
  /** Sostituibili nei test. */
  chat?: (provider: AiProvider, apiKey: string) => ChatFn
  probe?: (baseUrl: string) => Promise<ProbeResult>
  now?: () => Date
  /** Attesa tra un tentativo e l'altro (sostituibile nei test). */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
  fetch?: typeof fetch
  /** AI integrata nell'app (modello .gguf): conta come AI locale, prima dei servizi locali esterni. */
  builtin?: { ready(): Promise<boolean>; chat: ChatFn; model(): string | null }
}

/** Provider "virtuale" dell'AI integrata: indirizzo locale, nessuna chiave, nessun limite. */
export const BUILTIN_PROVIDER_ID = 'integrata'

/** Attese prima di ritentare quando il servizio è sovraccarico (errori 500, 502, 503, 504). */
export const OVERLOAD_RETRY_DELAYS_MS = [3_000, 8_000]
/** Dopo tante domande di fila con il servizio sovraccarico, il cloud si ferma per un po'. */
export const OVERLOAD_PAUSE_AFTER = 3
export const OVERLOAD_PAUSE_MS = 15 * 60_000

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    }, { once: true })
  })

/** Giorno locale (AAAA-MM-GG): il limite giornaliero segue il calendario dell'utente. */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const MAX_TOKENS = 16_000

export interface ProviderState {
  ready: boolean
  /** Cosa manca perché il provider possa essere usato. */
  missing: string[]
}

export type AiScope = 'local' | 'cloud'

/** Esito della sonda di un servizio locale: raggiungibile e modelli installati. */
export interface ProbeResult {
  reachable: boolean
  models: string[]
}

/** Interroga {baseUrl}/models (API compatibile) con un tempo massimo breve. Solo indirizzi locali. */
export async function probeLocal(baseUrl: string, fetchImpl: typeof fetch = fetch, timeoutMs = 2000): Promise<ProbeResult> {
  if (!isLocalUrl(baseUrl)) return { reachable: false, models: [] }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/models`, { signal: controller.signal, redirect: 'error' })
    if (!res.ok) return { reachable: true, models: [] }
    const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null
    const models = Array.isArray(body?.data) ? body.data.map((m) => (typeof m?.id === 'string' ? m.id : '')).filter(Boolean) : []
    return { reachable: true, models: models.slice(0, 200) }
  } catch {
    return { reachable: false, models: [] }
  } finally {
    clearTimeout(timer)
  }
}

export const scopeOf = (p: Pick<AiProvider, 'baseUrl'>): AiScope => (isLocalUrl(p.baseUrl) ? 'local' : 'cloud')

export function createCloudAi(deps: CloudDeps) {
  const now = () => (deps.now ? deps.now() : new Date())
  const chatFor = deps.chat ?? ((p: AiProvider, key: string) => createChat(p, key))
  const probe = deps.probe ?? ((url: string) => probeLocal(url))
  // Sonda dei servizi locali in cache per pochi secondi: evita una richiesta per ogni domanda.
  const probeCache = new Map<string, { at: number; ok: boolean }>()

  function providerState(p: AiProvider): ProviderState {
    const missing: string[] = []
    if (!p.enabled) missing.push('disattivato')
    if (scopeOf(p) === 'cloud') {
      // Per i servizi su questo computer chiave e consenso non servono: i dati non lasciano il PC.
      if (!deps.secrets.has(p.id)) missing.push('chiave non salvata')
      if (!p.consentAt) missing.push('consenso all’invio non dato')
    }
    return { ready: missing.length === 0, missing }
  }

  const builtinProvider = (): AiProvider | null => {
    const m = deps.builtin?.model()
    if (!m) return null
    return {
      id: BUILTIN_PROVIDER_ID,
      name: 'AI integrata',
      kind: 'openai-compatible',
      baseUrl: 'http://127.0.0.1/integrata',
      model: m.replace(/\.gguf$/i, ''),
      enabled: true,
      priceInputPerM: 0,
      priceOutputPerM: 0,
      consentAt: null
    } as AiProvider
  }
  const usable = (scope: AiScope) => {
    const list = deps.settings().aiProviders.filter((p) => scopeOf(p) === scope && providerState(p).ready)
    const b = scope === 'local' ? builtinProvider() : null
    return b ? [b, ...list] : list
  }
  const today = () => localDay(now())
  const cloudIds = () => deps.settings().aiProviders.filter((p) => scopeOf(p) === 'cloud').map((p) => p.id)
  /** Il limite giornaliero vale solo per le richieste cloud (quelle che possono costare). */
  /** Pausa automatica del cloud dopo molti errori di sovraccarico di fila (evita richieste inutili). */
  let overloadStreak = 0
  let pausedUntil = 0
  const noteOverload = (overloaded: boolean) => {
    if (!overloaded) {
      overloadStreak = 0
      pausedUntil = 0
      return
    }
    overloadStreak++
    if (overloadStreak >= OVERLOAD_PAUSE_AFTER) pausedUntil = now().getTime() + OVERLOAD_PAUSE_MS
  }
  const usedToday = () => deps.usage.requestsOn(today(), cloudIds())
  const remainingToday = () => Math.max(0, deps.settings().aiDailyLimit - usedToday())

  async function localReachable(p: AiProvider): Promise<boolean> {
    if (p.id === BUILTIN_PROVIDER_ID) return deps.builtin ? deps.builtin.ready() : false
    const cached = probeCache.get(p.baseUrl)
    if (cached && now().getTime() - cached.at < 15_000) return cached.ok
    const ok = p.kind === 'openai-compatible' ? (await probe(p.baseUrl)).reachable : true
    probeCache.set(p.baseUrl, { at: now().getTime(), ok })
    return ok
  }

  async function availability(scope: AiScope): Promise<VerifierAvailability> {
    const s = deps.settings()
    if (scope === 'cloud') {
      if (!usesCloudAi(s.aiMode)) return { available: false, reason: 'AI cloud disattivata' }
      if (s.offlineMode) return { available: false, reason: 'modalità offline attiva' }
      if (usable('cloud').length === 0) return { available: false, reason: 'nessun provider cloud pronto (chiave, consenso o attivazione mancanti)' }
      if (!deps.isOnline()) return { available: false, reason: 'computer offline' }
      if (pausedUntil > now().getTime()) {
        const at = new Date(pausedUntil).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
        return { available: false, reason: `il servizio cloud risponde "sovraccarico" da diverse richieste: nuovo tentativo dopo le ${at}` }
      }
      if (remainingToday() === 0) {
        return { available: false, reason: `limite giornaliero raggiunto (${usedToday()} richieste cloud oggi, limite ${s.aiDailyLimit})` }
      }
      return { available: true }
    }
    if (!usesLocalAi(s.aiMode)) return { available: false, reason: 'AI locale disattivata' }
    const list = usable('local')
    if (list.length === 0) return { available: false, reason: 'nessun servizio AI locale configurato' }
    for (const p of list) if (await localReachable(p)) return { available: true }
    return { available: false, reason: 'il servizio AI locale non risponde (è avviato?)' }
  }

  /** Una richiesta, ritentata poco dopo se il servizio è solo sovraccarico (es. errore 503 dei piani gratuiti). */
  async function call(p: AiProvider, system: string, user: string, signal: AbortSignal, maxTokens = MAX_TOKENS) {
    const sleep = deps.sleep ?? defaultSleep
    for (let attempt = 0; ; attempt++) {
      try {
        return await callOnce(p, system, user, signal, maxTokens)
      } catch (e) {
        const overloaded = e instanceof AiCallError && e.kind === 'server' && e.status !== undefined && [500, 502, 503, 504].includes(e.status)
        const delay = OVERLOAD_RETRY_DELAYS_MS[attempt]
        if (!overloaded || delay === undefined || signal.aborted) throw e
        if (scopeOf(p) === 'cloud' && remainingToday() === 0) throw e
        await sleep(delay, signal)
        if (signal.aborted) throw e
      }
    }
  }

  async function callOnce(p: AiProvider, system: string, user: string, signal: AbortSignal, maxTokens = MAX_TOKENS) {
    const key = deps.secrets.get(p.id)
    if (key === null && scopeOf(p) === 'cloud') throw new AiCallError('auth', 'Chiave non salvata.')
    const day = today()
    try {
      const chat = p.id === BUILTIN_PROVIDER_ID && deps.builtin ? deps.builtin.chat : chatFor(p, key ?? '')
      const res = await chat({ system, user, maxTokens, signal })
      deps.usage.record(day, p.id, { requests: 1, inputTokens: res.inputTokens, outputTokens: res.outputTokens, errors: 0 })
      return res
    } catch (e) {
      // Un servizio sovraccarico o irraggiungibile non ha elaborato nulla: l'errore si registra ma non consuma il limite.
      const notServed = e instanceof AiCallError && (e.kind === 'server' || e.kind === 'network' || e.kind === 'aborted')
      deps.usage.record(day, p.id, { requests: notServed ? 0 : 1, inputTokens: 0, outputTokens: 0, errors: 1 })
      if (scopeOf(p) === 'local') probeCache.delete(p.baseUrl)
      throw e
    }
  }

  function makeVerifier(scope: AiScope): Verifier {
    return {
      id: scope === 'cloud' ? CLOUD_VERIFIER_ID : LOCAL_VERIFIER_ID,
      label: scope === 'cloud' ? 'AI cloud' : 'AI locale',
      mode: scope,
      availability: () => availability(scope),
      async verify(input: VerificationInput, signal: AbortSignal): Promise<VerifierOutput> {
        const user = buildUserMessage(input)
        let retryable: string | null = null
        let permanent: string | null = null
        for (const p of usable(scope)) {
          if (scope === 'cloud' && remainingToday() === 0) {
            retryable ??= 'Limite giornaliero di richieste raggiunto'
            break
          }
          try {
            const res = await call(p, SYSTEM_PROMPT, user, signal)
            if (scope === 'cloud') noteOverload(false)
            const meta = { model: res.model || p.model, provider: p.name }
            if (res.refused) return refusalOutput(meta)
            if (res.truncated) throw new AiCallError('server', 'Risposta troncata dal servizio.')
            try {
              return toVerifierOutput(res.text, meta)
            } catch {
              throw new AiCallError('server', 'Il modello non ha restituito una valutazione nel formato richiesto.')
            }
          } catch (e) {
            if (!(e instanceof AiCallError)) throw e
            if (e.kind === 'aborted') throw new TemporaryVerificationError('Tempo massimo superato')
            if (scope === 'cloud') noteOverload(e.kind === 'server')
            const msg = `${p.name}: ${e.message}`
            if (e.retryable) retryable = msg
            else permanent = msg
          }
        }
        if (retryable) throw new TemporaryVerificationError(retryable)
        throw new VerifierFailure(permanent ?? 'Nessun provider AI pronto', false)
      }
    }
  }

  /**
   * Una richiesta all'AI locale (integrata o servizio su questo computer), per compiti diversi dalla
   * verifica (es. dividere le domande in importazione). I dati non lasciano il PC. null se non ce n'è una.
   */
  async function localChat(system: string, user: string, signal: AbortSignal, maxTokens = 6000): Promise<string | null> {
    for (const p of usable('local')) {
      if (!(await localReachable(p))) continue
      const res = await call(p, system, user, signal, maxTokens)
      return res.text
    }
    return null
  }

  /**
   * Una richiesta secondo le impostazioni AI: prima il cloud (se attivo, pronto e con consenso), poi l'AI locale.
   * null se nessuna AI è disponibile.
   */
  async function chat(
    system: string,
    user: string,
    signal: AbortSignal,
    maxTokens = MAX_TOKENS
  ): Promise<{ text: string; scope: AiScope; provider: string } | null> {
    let lastError: unknown = null
    for (const scope of ['cloud', 'local'] as const) {
      if (!(await availability(scope)).available) continue
      for (const p of usable(scope)) {
        if (scope === 'local' && !(await localReachable(p))) continue
        if (scope === 'cloud' && remainingToday() === 0) break
        try {
          const res = await call(p, system, user, signal, maxTokens)
          if (scope === 'cloud') noteOverload(false)
          if (res.refused || res.truncated) continue
          return { text: res.text, scope, provider: p.name }
        } catch (e) {
          if (e instanceof AiCallError && e.kind === 'aborted') throw e
          if (scope === 'cloud' && e instanceof AiCallError) noteOverload(e.kind === 'server')
          lastError = e
        }
      }
    }
    if (lastError) throw lastError
    return null
  }

  return {
    chat,
    localChat,
    verifier: makeVerifier('cloud'),
    localVerifier: makeVerifier('local'),
    providerState,
    builtinProvider,
    remainingToday,
    today,
    availability,

    /** Prova di connessione: non invia contenuti dell'utente. */
    async testProvider(p: AiProvider): Promise<{ ok: boolean; message: string; model: string }> {
      const scope = scopeOf(p)
      if (scope === 'cloud') {
        if (deps.settings().offlineMode) return { ok: false, message: 'Modalità offline attiva: nessuna richiesta verso Internet.', model: '' }
        if (!deps.secrets.has(p.id)) return { ok: false, message: 'Salva prima la chiave.', model: '' }
        if (!deps.isOnline()) return { ok: false, message: 'Il computer risulta offline.', model: '' }
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), scope === 'local' ? 180_000 : 60_000)
      try {
        const res = await call(p, 'Rispondi solo con la parola OK.', 'Prova di connessione.', controller.signal)
        probeCache.delete(p.baseUrl)
        if (scope === 'cloud') noteOverload(false)
        return { ok: true, message: 'Connessione riuscita.', model: res.model || p.model }
      } catch (e) {
        if (e instanceof AiCallError) {
          const message =
            e.kind === 'aborted'
              ? 'Il servizio non ha risposto in tempo.'
              : scope === 'local' && e.kind === 'network'
                ? 'Il servizio locale non risponde: controlla che sia avviato e che l’indirizzo sia giusto.'
                : e.message
          return { ok: false, message, model: '' }
        }
        throw e
      } finally {
        clearTimeout(timer)
      }
    },

    /**
     * Modelli offerti dal servizio (API compatibili: GET /models). Non invia contenuti e non conta nel limite.
     * Serve a scegliere un modello preciso quando un alias (es. "...-latest") non risponde.
     */
    async listModels(p: AiProvider): Promise<string[]> {
      if (p.kind !== 'openai-compatible') throw new AiCallError('request', 'Elenco dei modelli disponibile solo per le API compatibili.')
      const key = deps.secrets.get(p.id)
      if (scopeOf(p) === 'cloud') {
        if (deps.settings().offlineMode) throw new AiCallError('network', 'Modalità offline attiva.')
        if (key === null) throw new AiCallError('auth', 'Salva prima la chiave.')
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 20_000)
      try {
        const res = await (deps.fetch ?? fetch)(`${p.baseUrl}/models`, {
          headers: key ? { Authorization: `Bearer ${key}` } : {},
          signal: controller.signal,
          redirect: 'error'
        })
        if (!res.ok) throw errorForStatus(res.status)
        const body = (await res.json().catch(() => null)) as { data?: Array<{ id?: unknown }> } | null
        const ids = Array.isArray(body?.data) ? body.data.map((m) => (typeof m?.id === 'string' ? m.id.replace(/^models\//, '') : '')).filter(Boolean) : []
        return [...new Set(ids)].sort().slice(0, 300)
      } catch (e) {
        if (e instanceof AiCallError) throw e
        throw new AiCallError('network', 'Il servizio non risponde: controlla la connessione.')
      } finally {
        clearTimeout(timer)
      }
    },

    /** Cerca i servizi locali più comuni e i modelli installati. Nessuna richiesta verso Internet. */
    async discoverLocal() {
      return Promise.all(LOCAL_SERVICES.map(async (svc) => ({ ...svc, ...(await probe(svc.baseUrl)) })))
    }
  }
}

export type CloudAi = ReturnType<typeof createCloudAi>

/** Stima indicativa di richieste, token e costo per verificare n domande con il primo provider pronto. */
export function estimateCloud(n: number, provider: AiProvider | undefined) {
  const inputTokens = n * ESTIMATED_TOKENS_PER_REQUEST.input
  const outputTokens = n * ESTIMATED_TOKENS_PER_REQUEST.output
  const cost =
    provider && provider.priceInputPerM !== null && provider.priceOutputPerM !== null
      ? (inputTokens * provider.priceInputPerM + outputTokens * provider.priceOutputPerM) / 1_000_000
      : null
  return { requests: n, inputTokens, outputTokens, cost, providerName: provider?.name ?? null }
}

export function costOf(row: Pick<UsageRow, 'inputTokens' | 'outputTokens'>, p: AiProvider | undefined): number | null {
  if (!p || p.priceInputPerM === null || p.priceOutputPerM === null) return null
  return (row.inputTokens * p.priceInputPerM + row.outputTokens * p.priceOutputPerM) / 1_000_000
}
