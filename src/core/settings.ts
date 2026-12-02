import { z } from 'zod'

export const THEMES = ['system', 'light', 'dark'] as const

/** Impostazioni di base. Le sezioni AI, privacy e costi arriveranno con le milestone successive. */
export const appSettings = z.object({
  theme: z.enum(THEMES).default('system'),
  /** Numero massimo di copie di sicurezza automatiche da conservare. */
  keepBackups: z.number().int().min(1).max(100).default(10)
})
export type AppSettings = z.output<typeof appSettings>
export const DEFAULT_SETTINGS: AppSettings = appSettings.parse({})
