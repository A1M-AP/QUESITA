import type { UsageDelta, UsageRow, UsageStore } from '../core/ai/cloudVerifier'
import type { Db } from './database'

/** Contatori di utilizzo dei provider AI. Registra solo numeri: mai prompt, risposte o chiavi. */
export class SqliteAiUsageStore implements UsageStore {
  constructor(private readonly db: Db) {}

  record(day: string, providerId: string, d: UsageDelta): void {
    this.db
      .prepare(
        `INSERT INTO ai_usage (day, provider_id, requests, input_tokens, output_tokens, errors) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(day, provider_id) DO UPDATE SET
           requests = requests + excluded.requests,
           input_tokens = input_tokens + excluded.input_tokens,
           output_tokens = output_tokens + excluded.output_tokens,
           errors = errors + excluded.errors`
      )
      .run(day, providerId, d.requests, d.inputTokens, d.outputTokens, d.errors)
  }

  requestsOn(day: string, providerIds?: string[]): number {
    if (providerIds && providerIds.length === 0) return 0
    const filter = providerIds ? ` AND provider_id IN (${providerIds.map(() => '?').join(', ')})` : ''
    const r = this.db
      .prepare(`SELECT COALESCE(SUM(requests), 0) n FROM ai_usage WHERE day = ?${filter}`)
      .get(day, ...(providerIds ?? [])) as { n: number }
    return Number(r.n)
  }

  list(sinceDay: string): UsageRow[] {
    return (
      this.db
        .prepare('SELECT * FROM ai_usage WHERE day >= ? ORDER BY day DESC, provider_id')
        .all(sinceDay) as Array<Record<string, unknown>>
    ).map((r) => ({
      day: String(r.day),
      providerId: String(r.provider_id),
      requests: Number(r.requests),
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      errors: Number(r.errors)
    }))
  }
}
