import { appSettings, type AppSettings } from '../core/settings'
import type { Db } from './database'

/** Legge e salva le impostazioni; valori non validi tornano ai predefiniti invece di bloccare l'app. */
export class SettingsStore {
  constructor(private readonly db: Db) {}

  get(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM app_settings').all() as Array<{
      key: string
      value: string
    }>
    const raw: Record<string, unknown> = {}
    for (const r of rows) {
      try {
        raw[r.key] = JSON.parse(r.value)
      } catch {
        // valore corrotto: ignorato, si usa il predefinito
      }
    }
    const result = appSettings.safeParse(raw)
    if (result.success) return result.data
    // Tiene i valori validi campo per campo.
    const fallback = appSettings.parse({})
    for (const key of Object.keys(fallback) as Array<keyof AppSettings>) {
      const single = appSettings.shape[key].safeParse(raw[key])
      if (single.success) (fallback as Record<string, unknown>)[key] = single.data
    }
    return fallback
  }

  update(patch: unknown): AppSettings {
    const merged = appSettings.parse({ ...this.get(), ...(patch as object) })
    const stmt = this.db.prepare(
      `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    const now = new Date().toISOString()
    for (const [k, v] of Object.entries(merged)) stmt.run(k, JSON.stringify(v), now)
    return merged
  }
}
