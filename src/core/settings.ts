import { z } from 'zod'
import { searchSettings } from './search/service'

export const THEMES = ['system', 'light', 'dark', 'contrast'] as const

export const AI_MODES = ['off', 'local', 'cloud', 'combined'] as const
export type AiMode = (typeof AI_MODES)[number]

export const AI_MODE_LABEL: Record<AiMode, string> = {
  off: 'Solo controlli locali',
  local: 'AI locale',
  cloud: 'AI cloud',
  combined: 'AI cloud, poi locale'
}
export const usesLocalAi = (m: AiMode) => m === 'local' || m === 'combined'
export const usesCloudAi = (m: AiMode) => m === 'cloud' || m === 'combined'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
/** Servizio su questo computer: i dati non lasciano il PC. */
export function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTS.includes(new URL(url).hostname)
  } catch {
    return false
  }
}

/** Servizi locali comuni con API compatibile: usati dal rilevamento automatico. */
export const LOCAL_SERVICES = [
  { name: 'Ollama', baseUrl: 'http://localhost:11434/v1' },
  { name: 'LM Studio', baseUrl: 'http://localhost:1234/v1' }
] as const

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
 * Servizi AI cloud che offrono un piano gratuito con API compatibile Chat Completions.
 * Sono solo suggerimenti modificabili: limiti, modelli e condizioni li decide il fornitore e possono cambiare.
 */
export const FREE_AI_PRESETS = [
  {
    name: 'Google Gemini (piano gratuito)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    keyPage: 'https://aistudio.google.com/apikey',
    note: 'Chiave gratuita da Google AI Studio. Nel piano gratuito Google può usare i contenuti inviati per migliorare i propri servizi.'
  },
  {
    name: 'Groq (piano gratuito)',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    keyPage: 'https://console.groq.com/keys',
    note: 'Modelli aperti molto veloci, con limiti di richieste al minuto e al giorno.'
  },
  {
    name: 'OpenRouter (modelli gratuiti)',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: '',
    keyPage: 'https://openrouter.ai/settings/keys',
    note: 'Molti modelli, alcuni gratuiti (il nome termina con “:free”). Scegli il modello dall’elenco sul sito.'
  }
] as const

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
      return u.protocol === 'http:' && LOCAL_HOSTS.includes(u.hostname)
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
  /**
   * Prima l'AI cloud (se configurata, con chiave e consenso), poi quella locale, poi i controlli locali.
   * Senza un provider cloud pronto nessun dato lascia il computer.
   */
  aiMode: z.enum(AI_MODES).default('combined'),
  aiProviders: z.array(aiProvider).max(10).default([]),
  /** Modalità offline: nessuna richiesta verso Internet, anche se l'AI cloud è configurata. I servizi locali restano usabili. */
  offlineMode: z.boolean().default(false),
  /** Se l'AI non è disponibile (offline, limite raggiunto, servizio locale spento…) si usano i controlli locali. */
  aiFallbackToLocal: z.boolean().default(true),
  /** Numero massimo di richieste cloud al giorno, per tutti i provider insieme. */
  aiDailyLimit: z.number().int().min(1).max(10_000).default(100),
  /** Oltre questo numero di domande in coda la verifica cloud si mette in pausa e chiede conferma. */
  aiBulkThreshold: z.number().int().min(1).max(10_000).default(20),
  /** Servizi gratuiti di ricerca fonti: tutti disattivati finché l'utente non li attiva. */
  search: searchSettings.default(searchSettings.parse({})),
  /** Ricerche fatte oggi (giorno locale AAAA-MM-GG), per il limite giornaliero. */
  /** Notifiche di Windows per esami vicini e impegni del giorno. */
  examReminders: z.boolean().default(true),
  /** Giorni prima dell'esame in cui avvisare. */
  reminderDays: z.array(z.number().int().min(0).max(60)).max(6).default([7, 3, 1, 0]),
  /** Avvisi già mostrati (per non ripeterli). */
  remindersSent: z.array(z.string().max(120)).max(300).default([]),
  searchUsage: z.object({ day: z.string().max(10), count: z.number().int().min(0) }).default({ day: '', count: 0 }),
  /** Cartella in più (es. OneDrive) dove salvare ogni giorno una copia di sicurezza. Si sceglie solo dalla finestra di sistema. */
  backupMirrorDir: z.string().max(1_000).nullable().default(null),
  /** Durata del timer di studio e della pausa, in minuti. */
  timerFocusMinutes: z.number().int().min(1).max(180).default(25),
  timerBreakMinutes: z.number().int().min(1).max(60).default(5),
  /**
   * Riquadri visibili della dashboard, nell'ordine scelto; null = disposizione predefinita.
   * Ogni riquadro ha una larghezza in colonne (su 12) e un'altezza in pixel (null = automatica).
   * Le versioni precedenti salvavano solo gli identificativi: restano validi.
   */
  dashboardLayout: z
    .array(
      z.union([
        z.string().max(40),
        z.object({
          id: z.string().max(40),
          w: z.number().int().min(3).max(12),
          h: z.number().int().min(120).max(2000).nullable()
        })
      ])
    )
    .max(30)
    .nullable()
    .default(null),
  /** AI integrata: file del modello scelto nella cartella dei modelli (null = spenta). */
  builtinAiModel: z.string().max(200).nullable().default(null),
  /** Usa la scheda video se c'è ("auto") oppure solo il processore. */
  builtinAiGpu: z.enum(['auto', 'cpu']).default('auto'),
  /**
   * Regola «la risposta X è sempre quella esatta» dichiarata da un file: chiedere nell'anteprima,
   * applicarla da sola oppure ignorarla sempre.
   */
  answerRuleMode: z.enum(['ask', 'auto', 'never']).default('ask')
})
export type AppSettings = z.output<typeof appSettings>
export const DEFAULT_SETTINGS: AppSettings = appSettings.parse({})

/** Chiavi che la schermata Impostazioni generica non può modificare (hanno metodi dedicati e controlli). */
export const PROTECTED_SETTINGS = ['aiProviders', 'search', 'searchUsage', 'remindersSent', 'backupMirrorDir', 'builtinAiModel'] as const
