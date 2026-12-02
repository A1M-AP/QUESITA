/**
 * Casi d'uso della configurazione AI: provider, chiavi, consenso, opzioni e protezione dalle verifiche massive.
 * Le chiavi entrano solo da qui e non vengono mai restituite all'interfaccia.
 */
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { notFound, UserFacingError } from '../errors'
import { AI_MODES, aiProvider, type AiProvider, type AppSettings } from '../settings'
import type { VerificationService } from '../verification/service'
import { costOf, localDay, type CloudAi, type SecretStore } from './cloudVerifier'

export interface AiSettingsDeps {
  settings: { get(): AppSettings; update(patch: unknown): AppSettings }
  secrets: SecretStore
  cloud: Pick<CloudAi, 'providerState' | 'remainingToday' | 'testProvider' | 'today' | 'verifier'>
  verification: Pick<VerificationService, 'countLatestModeNotIn' | 'enqueueLatestModeNotIn' | 'queuedCount'>
  usage?: { list(sinceDay: string): Array<{ day: string; providerId: string; requests: number; inputTokens: number; outputTokens: number; errors: number }> }
  log: { info(m: string): void }
  estimate: (n: number) => { requests: number; inputTokens: number; outputTokens: number; cost: number | null; providerName: string | null }
  isOnline?: () => boolean
  now?: () => Date
}

/** Modalità già valutate da non rifare in blocco: l'AI cloud stessa e le revisioni dell'utente. */
const AI_DONE_MODES = ['cloud', 'manual'] as const

const providerInput = z.object({
  id: z.string().max(64).optional(),
  name: z.string(),
  kind: z.string(),
  baseUrl: z.string(),
  model: z.string(),
  enabled: z.boolean().optional(),
  priceInputPerM: z.number().nullable().optional(),
  priceOutputPerM: z.number().nullable().optional()
})

const optionsInput = z
  .object({
    aiMode: z.enum(AI_MODES),
    aiFallbackToLocal: z.boolean(),
    aiDailyLimit: z.number().int().min(1, 'Almeno 1 richiesta al giorno').max(10_000),
    aiBulkThreshold: z.number().int().min(1, 'Almeno 1 domanda').max(10_000)
  })
  .partial()

const keyInput = z
  .string()
  .trim()
  .min(8, 'La chiave sembra troppo corta')
  .max(500, 'La chiave è troppo lunga')
  .refine((k) => !/\s/.test(k), 'La chiave non deve contenere spazi')

export function createAiSettingsService(deps: AiSettingsDeps) {
  const now = () => (deps.now ? deps.now() : new Date())
  const providers = () => deps.settings.get().aiProviders
  const findProvider = (id: unknown): AiProvider => {
    const p = typeof id === 'string' ? providers().find((x) => x.id === id) : undefined
    if (!p) throw notFound('Provider')
    return p
  }
  const saveProviders = (list: AiProvider[]) => deps.settings.update({ aiProviders: list })
  const pendingForAi = () => deps.verification.countLatestModeNotIn([...AI_DONE_MODES])

  /** AI cloud attiva con almeno un provider pronto: solo allora una coda lunga può generare costi. */
  const cloudActive = () => deps.settings.get().aiMode === 'cloud' && providers().some((p) => deps.cloud.providerState(p).ready)

  return {
    status() {
      const s = deps.settings.get()
      const since = localDay(new Date(now().getTime() - 29 * 86_400_000))
      const byId = new Map(s.aiProviders.map((p) => [p.id, p]))
      const usage = (deps.usage?.list(since) ?? []).map((r) => ({
        ...r,
        providerName: byId.get(r.providerId)?.name ?? 'Provider eliminato',
        cost: costOf(r, byId.get(r.providerId))
      }))
      const today = deps.cloud.today()
      const todayRows = usage.filter((r) => r.day === today)
      const queued = deps.verification.queuedCount()
      const pending = pendingForAi()
      const remaining = deps.cloud.remainingToday()
      return {
        mode: s.aiMode,
        fallbackToLocal: s.aiFallbackToLocal,
        dailyLimit: s.aiDailyLimit,
        bulkThreshold: s.aiBulkThreshold,
        encryption: deps.secrets.status(),
        online: deps.isOnline ? deps.isOnline() : true,
        cloudActive: cloudActive(),
        /** Perché l'AI cloud non viene usata in questo momento (null se è disponibile). */
        cloudUnavailableReason: (() => {
          const a = deps.cloud.verifier.availability() as { available: boolean; reason?: string }
          return a.available ? null : (a.reason ?? 'non disponibile')
        })(),
        today: {
          day: today,
          requests: todayRows.reduce((a, r) => a + r.requests, 0),
          remaining: deps.cloud.remainingToday(),
          cost: todayRows.some((r) => r.cost !== null) ? todayRows.reduce((a, r) => a + (r.cost ?? 0), 0) : null
        },
        providers: s.aiProviders.map((p) => ({
          ...p,
          hasKey: deps.secrets.has(p.id),
          keyHint: deps.secrets.hint(p.id),
          state: deps.cloud.providerState(p)
        })),
        usage,
        queued,
        queuedEstimate: deps.estimate(queued),
        pendingForAi: pending,
        /** Quante ne partirebbero oggi con "Verifica con AI": il limite giornaliero non si supera. */
        pendingToday: Math.min(pending, remaining),
        pendingEstimate: deps.estimate(Math.min(pending, remaining))
      }
    },

    updateOptions(patch: unknown) {
      const p = optionsInput.parse(patch)
      const before = deps.settings.get().aiMode
      deps.settings.update(p)
      if (p.aiMode && p.aiMode !== before) deps.log.info(`Modalità AI: ${p.aiMode}`)
      // Attivando l'AI cloud con molte domande già in coda, si chiede conferma prima di partire.
      this.guardBulk()
      return this.status()
    },

    saveProvider(input: unknown) {
      const raw = providerInput.parse(input)
      const list = providers()
      const existing = raw.id ? list.find((p) => p.id === raw.id) : undefined
      if (raw.id && !existing) throw notFound('Provider')
      if (!existing && list.length >= 10) throw new UserFacingError('Puoi configurare al massimo 10 provider.', 'validation')
      const next = aiProvider.parse({
        id: existing?.id ?? randomUUID(),
        name: raw.name,
        kind: raw.kind,
        baseUrl: raw.baseUrl,
        model: raw.model,
        enabled: raw.enabled ?? existing?.enabled ?? true,
        priceInputPerM: raw.priceInputPerM ?? null,
        priceOutputPerM: raw.priceOutputPerM ?? null,
        consentAt: existing?.consentAt ?? null
      })
      if (existing && (existing.baseUrl !== next.baseUrl || existing.kind !== next.kind)) {
        // Destinazione cambiata: il consenso va rinnovato e la chiave non segue il nuovo indirizzo.
        next.consentAt = null
        if (new URL(existing.baseUrl).host !== new URL(next.baseUrl).host) deps.secrets.delete(next.id)
      }
      saveProviders(existing ? list.map((p) => (p.id === next.id ? next : p)) : [...list, next])
      deps.log.info(existing ? 'Provider AI aggiornato' : 'Provider AI aggiunto')
      return this.status()
    },

    deleteProvider(id: unknown) {
      const p = findProvider(id)
      deps.secrets.delete(p.id)
      saveProviders(providers().filter((x) => x.id !== p.id))
      deps.log.info('Provider AI eliminato insieme alla sua chiave')
      return this.status()
    },

    moveProvider(id: unknown, dir: unknown) {
      const p = findProvider(id)
      const list = [...providers()]
      const i = list.findIndex((x) => x.id === p.id)
      const j = dir === 'up' ? i - 1 : i + 1
      if (j >= 0 && j < list.length) {
        ;[list[i], list[j]] = [list[j]!, list[i]!]
        saveProviders(list)
      }
      return this.status()
    },

    setKey(id: unknown, key: unknown) {
      const p = findProvider(id)
      const r = keyInput.safeParse(key)
      if (!r.success) throw new UserFacingError(r.error.issues[0]?.message ?? 'Chiave non valida', 'validation', { key: r.error.issues[0]?.message ?? '' })
      deps.secrets.set(p.id, r.data)
      deps.log.info('Chiave di un provider AI salvata (cifrata)')
      return this.status()
    },

    deleteKey(id: unknown) {
      const p = findProvider(id)
      deps.secrets.delete(p.id)
      deps.log.info('Chiave di un provider AI eliminata')
      return this.status()
    },

    setConsent(id: unknown, given: unknown) {
      const p = findProvider(id)
      if (typeof given !== 'boolean') throw new UserFacingError('Valore non valido', 'validation')
      saveProviders(providers().map((x) => (x.id === p.id ? { ...x, consentAt: given ? now().toISOString() : null } : x)))
      deps.log.info(given ? 'Consenso all’invio dati dato a un provider AI' : 'Consenso all’invio dati revocato')
      this.guardBulk()
      return this.status()
    },

    testProvider(id: unknown) {
      return deps.cloud.testProvider(findProvider(id))
    },

    /** Su conferma esplicita: accoda per l'AI le domande non ancora valutate dall'AI o dall'utente e riprende la coda. */
    verifyPending(): number {
      if (!cloudActive()) throw new UserFacingError('Attiva l’AI cloud e completa almeno un provider (chiave e consenso).', 'conflict')
      const max = deps.cloud.remainingToday()
      if (max === 0) throw new UserFacingError('Limite giornaliero di richieste raggiunto: riprova domani o alza il limite.', 'conflict')
      const n = deps.verification.enqueueLatestModeNotIn([...AI_DONE_MODES], 'verifica AI richiesta', max)
      deps.settings.update({ verificationPaused: false })
      deps.log.info(`Verifica AI richiesta per ${n} domande`)
      return n
    },

    /**
     * Nessuna elaborazione cloud massiva a sorpresa: se l'AI cloud è attiva e la coda supera la soglia,
     * la coda va in pausa e l'utente vede la stima prima di riprenderla.
     */
    guardBulk(): boolean {
      const s = deps.settings.get()
      if (s.verificationPaused || !cloudActive()) return false
      const queued = deps.verification.queuedCount()
      if (queued <= s.aiBulkThreshold) return false
      deps.settings.update({ verificationPaused: true })
      deps.log.info(`Coda di verifica in pausa: ${queued} domande in attesa superano la soglia per l'AI cloud`)
      return true
    }
  }
}

export type AiSettingsService = ReturnType<typeof createAiSettingsService>
