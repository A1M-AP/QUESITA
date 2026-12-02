import { z } from 'zod'

export const THEMES = ['system', 'light', 'dark'] as const

export const AI_MODES = ['off', 'cloud'] as const
export type AiMode = (typeof AI_MODES)[number]

export const PROVIDER_KINDS = ['anthropic', 'openai-compatible'] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export const PROVIDER_KIND_LABEL: Record<ProviderKind, string> = {
  anthropic: 'API Messages (Anthropic)',
  'openai-compatible': 'API compatibile Chat Completions'
}

/** Suggerimenti per il modulo di un nuovo provider: l'utente può cambiarli liberamente. */
export const PROVIDER_PRESETS: Record<ProviderKind, { baseUrl: string; model: string }> = {
  anthropic: { baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' },
  'openai-compatible': { baseUrl: 'https://', model: '' }
}

/**
 * Indirizzo del servizio: https obbligatorio; http solo verso questo computer (servizi locali).
 * La chiave viene inviata solo a questo indirizzo.
 */
export const providerBaseUrl = z
  .string()
  .trim()
  .min(1, 'Indica l’indirizzo del servizio')
  .max(300)
  .refine((v) => {
    try {
      const u = new URL(v)
      if (u.username || u.password) return false
      if (u.protocol === 'https:') return true
      return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    } catch {
      return false
    }
  }, 'Usa un indirizzo https (http è ammesso solo per servizi su questo computer)')
  .transform((v) => v.replace(/\/+$/, ''))

/** Provider AI configurato dall'utente. Nessun marchio o modello è fisso nel codice. */
export const aiProvider = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1, 'Dai un nome al provider').max(80),
  kind: z.enum(PROVIDER_KINDS),
  baseUrl: providerBaseUrl,
  model: z.string().trim().min(1, 'Indica il nome del modello').max(120),
  enabled: z.boolean().default(true),
  /** Prezzi indicativi per milione di token, inseriti dall'utente; servono solo alle stime. */
  priceInputPerM: z.number().min(0).max(10_000).nullable().default(null),
  priceOutputPerM: z.number().min(0).max(10_000).nullable().default(null),
  /** Momento in cui l'utente ha acconsentito all'invio dei dati a questo provider. */
  consentAt: z.string().nullable().default(null)
})
export type AiProvider = z.output<typeof aiProvider>

/** Impostazioni dell'app. Le sezioni AI locale e SaaS arriveranno con le milestone successive. */
export const appSettings = z.object({
  theme: z.enum(THEMES).default('system'),
  /** Numero massimo di copie di sicurezza automatiche da conservare. */
  keepBackups: z.number().int().min(1).max(100).default(10),
  /** Coda di verifica in pausa: nessun lavoro viene eseguito finché l'utente non la riprende. */
  verificationPaused: z.boolean().default(false),
  /** AI disattivata per impostazione predefinita: nessun dato lascia il computer. */
  aiMode: z.enum(AI_MODES).default('off'),
  aiProviders: z.array(aiProvider).max(10).default([]),
  /** Se l'AI cloud non è disponibile (offline, limite raggiunto…) si usano i controlli locali. */
  aiFallbackToLocal: z.boolean().default(true),
  /** Numero massimo di richieste cloud al giorno, per tutti i provider insieme. */
  aiDailyLimit: z.number().int().min(1).max(10_000).default(100),
  /** Oltre questo numero di domande in coda la verifica cloud si mette in pausa e chiede conferma. */
  aiBulkThreshold: z.number().int().min(1).max(10_000).default(20)
})
export type AppSettings = z.output<typeof appSettings>
export const DEFAULT_SETTINGS: AppSettings = appSettings.parse({})

/** Chiavi che la schermata Impostazioni generica non può modificare (hanno metodi dedicati e controlli). */
export const PROTECTED_SETTINGS = ['aiProviders'] as const
