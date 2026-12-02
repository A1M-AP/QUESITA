/**
 * Verificatore AI cloud: usa i provider configurati dall'utente, nell'ordine indicato, rispettando
 * consenso, chiavi, connessione e limite giornaliero. Nessun dato parte se una di queste condizioni manca.
 */
import type { AiProvider, AppSettings } from '../settings'
import {
  TemporaryVerificationError,
  VerifierFailure,
  type VerificationInput,
  type Verifier,
  type VerifierAvailability,
  type VerifierOutput
} from '../verification/types'
import { AiCallError, createChat, type ChatFn } from './adapters'
import { buildUserMessage, ESTIMATED_TOKENS_PER_REQUEST, refusalOutput, SYSTEM_PROMPT, toVerifierOutput } from './prompt'

export const CLOUD_VERIFIER_ID = 'ai-cloud'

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
  requestsOn(day: string): number
  list(sinceDay: string): UsageRow[]
}

export interface CloudDeps {
  settings: () => AppSettings
  secrets: SecretStore
  usage: UsageStore
  isOnline: () => boolean
  /** Sostituibile nei test. */
  chat?: (provider: AiProvider, apiKey: string) => ChatFn
  now?: () => Date
}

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

export function createCloudAi(deps: CloudDeps) {
  const now = () => (deps.now ? deps.now() : new Date())
  const chatFor = deps.chat ?? ((p: AiProvider, key: string) => createChat(p, key))

  function providerState(p: AiProvider): ProviderState {
    const missing: string[] = []
    if (!p.enabled) missing.push('disattivato')
    if (!deps.secrets.has(p.id)) missing.push('chiave non salvata')
    if (!p.consentAt) missing.push('consenso all’invio non dato')
    return { ready: missing.length === 0, missing }
  }

  const usable = () => deps.settings().aiProviders.filter((p) => providerState(p).ready)
  const today = () => localDay(now())
  const remainingToday = () => Math.max(0, deps.settings().aiDailyLimit - deps.usage.requestsOn(today()))

  function availability(): VerifierAvailability {
    const s = deps.settings()
    if (s.aiMode !== 'cloud') return { available: false, reason: 'AI cloud disattivata' }
    if (usable().length === 0) return { available: false, reason: 'nessun provider pronto (chiave, consenso o attivazione mancanti)' }
    if (!deps.isOnline()) return { available: false, reason: 'computer offline' }
    if (remainingToday() === 0) return { available: false, reason: `limite giornaliero di ${s.aiDailyLimit} richieste raggiunto` }
    return { available: true }
  }

  async function call(p: AiProvider, system: string, user: string, signal: AbortSignal) {
    const key = deps.secrets.get(p.id)
    if (key === null) throw new AiCallError('auth', 'Chiave non salvata.')
    const day = today()
    try {
      const res = await chatFor(p, key)({ system, user, maxTokens: MAX_TOKENS, signal })
      deps.usage.record(day, p.id, { requests: 1, inputTokens: res.inputTokens, outputTokens: res.outputTokens, errors: 0 })
      return res
    } catch (e) {
      deps.usage.record(day, p.id, { requests: 1, inputTokens: 0, outputTokens: 0, errors: 1 })
      throw e
    }
  }

  const verifier: Verifier = {
    id: CLOUD_VERIFIER_ID,
    label: 'AI cloud',
    mode: 'cloud',
    availability,
    async verify(input: VerificationInput, signal: AbortSignal): Promise<VerifierOutput> {
      const user = buildUserMessage(input)
      let retryable: string | null = null
      let permanent: string | null = null
      for (const p of usable()) {
        if (remainingToday() === 0) {
          retryable ??= 'Limite giornaliero di richieste raggiunto'
          break
        }
        try {
          const res = await call(p, SYSTEM_PROMPT, user, signal)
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
          const msg = `${p.name}: ${e.message}`
          if (e.retryable) retryable = msg
          else permanent = msg
        }
      }
      if (retryable) throw new TemporaryVerificationError(retryable)
      throw new VerifierFailure(permanent ?? 'Nessun provider AI pronto', false)
    }
  }

  return {
    verifier,
    providerState,
    remainingToday,
    today,

    /** Prova di connessione: non invia contenuti dell'utente. */
    async testProvider(p: AiProvider): Promise<{ ok: boolean; message: string; model: string }> {
      if (!deps.secrets.has(p.id)) return { ok: false, message: 'Salva prima la chiave.', model: '' }
      if (!deps.isOnline()) return { ok: false, message: 'Il computer risulta offline.', model: '' }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 60_000)
      try {
        const res = await call(p, 'Rispondi solo con la parola OK.', 'Prova di connessione.', controller.signal)
        return { ok: true, message: 'Connessione riuscita.', model: res.model || p.model }
      } catch (e) {
        if (e instanceof AiCallError) return { ok: false, message: e.kind === 'aborted' ? 'Il servizio non ha risposto in tempo.' : e.message, model: '' }
        throw e
      } finally {
        clearTimeout(timer)
      }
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
