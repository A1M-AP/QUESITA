/**
 * Adattatori verso i servizi AI cloud. Il tipo di API è scelto dall'utente; indirizzo e modello sono dati di configurazione.
 * - "anthropic": API Messages tramite l'SDK ufficiale;
 * - "openai-compatible": endpoint /chat/completions offerto da molti servizi e server locali.
 *
 * Gli errori vengono ricondotti a categorie con messaggi in italiano, senza riportare risposte, chiavi o contenuti.
 */
import Anthropic from '@anthropic-ai/sdk'
import type { AiProvider } from '../settings'

export interface ChatRequest {
  system: string
  user: string
  maxTokens: number
  signal: AbortSignal
}

export interface ChatResponse {
  text: string
  model: string
  inputTokens: number
  outputTokens: number
  /** Il servizio ha rifiutato di rispondere (filtri di sicurezza). */
  refused: boolean
  /** La risposta è stata troncata per il limite di lunghezza. */
  truncated: boolean
}

export type ChatFn = (req: ChatRequest) => Promise<ChatResponse>

export type AiErrorKind = 'auth' | 'rate' | 'network' | 'server' | 'request' | 'aborted'

export class AiCallError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    message: string,
    readonly status?: number
  ) {
    super(message)
    this.name = 'AiCallError'
  }
  /** Ha senso ritentare più tardi. */
  get retryable(): boolean {
    return this.kind === 'rate' || this.kind === 'network' || this.kind === 'server'
  }
}

export function errorForStatus(status: number): AiCallError {
  if (status === 401) return new AiCallError('auth', 'Chiave rifiutata dal servizio: controlla la chiave salvata.', status)
  if (status === 403) return new AiCallError('auth', 'Accesso negato dal servizio: la chiave non ha i permessi necessari.', status)
  if (status === 402) return new AiCallError('auth', 'Il servizio segnala un problema di pagamento o credito esaurito.', status)
  if (status === 404) return new AiCallError('request', 'Modello o indirizzo non trovato: controlla nome del modello e indirizzo.', status)
  if (status === 408) return new AiCallError('network', 'Il servizio non ha risposto in tempo.', status)
  if (status === 429) return new AiCallError('rate', 'Limite di richieste del servizio raggiunto: si riproverà più tardi.', status)
  if (status === 503 || status === 502 || status === 504) {
    return new AiCallError(
      'server',
      `Il servizio è sovraccarico in questo momento (errore ${status}): non dipende dalla chiave né da QUESITA. Si riproverà più tardi; intanto si usano i controlli locali.`,
      status
    )
  }
  if (status >= 500) return new AiCallError('server', `Il servizio è temporaneamente non disponibile (errore ${status}).`, status)
  return new AiCallError('request', `Richiesta rifiutata dal servizio (errore ${status}): controlla modello e impostazioni.`, status)
}

function anthropicChat(provider: AiProvider, apiKey: string, fetchImpl?: typeof fetch): ChatFn {
  const client = new Anthropic({
    apiKey,
    // Nessuna credenziale o impostazione letta dall'ambiente: si usa solo ciò che l'utente ha configurato.
    authToken: null,
    baseURL: provider.baseUrl,
    // I nuovi tentativi li gestisce la coda di verifica, con attese crescenti.
    maxRetries: 0,
    timeout: 120_000,
    logLevel: 'off',
    ...(fetchImpl ? { fetch: fetchImpl } : {})
  })
  return async (req) => {
    try {
      const res = await client.messages.create(
        {
          model: provider.model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: [{ role: 'user', content: req.user }]
        },
        { signal: req.signal }
      )
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
      return {
        text,
        model: res.model,
        inputTokens: res.usage.input_tokens ?? 0,
        outputTokens: res.usage.output_tokens ?? 0,
        refused: res.stop_reason === 'refusal',
        truncated: res.stop_reason === 'max_tokens'
      }
    } catch (e) {
      if (e instanceof Anthropic.APIUserAbortError) throw new AiCallError('aborted', 'Richiesta annullata.')
      if (e instanceof Anthropic.APIConnectionError) {
        throw new AiCallError('network', 'Impossibile raggiungere il servizio: controlla la connessione.')
      }
      if (e instanceof Anthropic.APIError && typeof e.status === 'number') throw errorForStatus(e.status)
      throw new AiCallError('request', 'Risposta del servizio non valida.')
    }
  }
}

const chatCompletion = {
  parse(body: unknown): { text: string; model: string; inputTokens: number; outputTokens: number; finish: string } {
    const b = body as {
      model?: unknown
      choices?: Array<{ message?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }>
      usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
    }
    const choice = Array.isArray(b?.choices) ? b.choices[0] : undefined
    const content = choice?.message?.content
    return {
      text: typeof content === 'string' ? content : '',
      model: typeof b?.model === 'string' ? b.model : '',
      inputTokens: Number(b?.usage?.prompt_tokens) || 0,
      outputTokens: Number(b?.usage?.completion_tokens) || 0,
      finish: choice?.message?.refusal ? 'refusal' : typeof choice?.finish_reason === 'string' ? choice.finish_reason : ''
    }
  }
}

function openAiCompatibleChat(provider: AiProvider, apiKey: string, fetchImpl: typeof fetch = fetch): ChatFn {
  return async (req) => {
    let res: Response
    try {
      res = await fetchImpl(`${provider.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {})
        },
        body: JSON.stringify({
          model: provider.model,
          max_tokens: req.maxTokens,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user }
          ]
        }),
        signal: req.signal,
        redirect: 'error'
      })
    } catch (e) {
      if (req.signal.aborted) throw new AiCallError('aborted', 'Richiesta annullata.')
      throw new AiCallError('network', 'Impossibile raggiungere il servizio: controlla la connessione e l’indirizzo.')
    }
    if (!res.ok) {
      // Il corpo dell'errore non viene letto né registrato: può contenere dati della richiesta.
      void res.body?.cancel().catch(() => undefined)
      throw errorForStatus(res.status)
    }
    let body: unknown
    try {
      body = await res.json()
    } catch {
      throw new AiCallError('server', 'Risposta del servizio non leggibile.')
    }
    const p = chatCompletion.parse(body)
    return {
      text: p.text,
      model: p.model || provider.model,
      inputTokens: p.inputTokens,
      outputTokens: p.outputTokens,
      refused: p.finish === 'refusal' || p.finish === 'content_filter',
      truncated: p.finish === 'length'
    }
  }
}

export function createChat(provider: AiProvider, apiKey: string, fetchImpl?: typeof fetch): ChatFn {
  return provider.kind === 'anthropic'
    ? anthropicChat(provider, apiKey, fetchImpl)
    : openAiCompatibleChat(provider, apiKey, fetchImpl)
}
