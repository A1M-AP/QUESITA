/**
 * Contratto IPC tra interfaccia (renderer) e processo principale.
 * Solo tipi: nessun codice Node arriva al renderer.
 */
import type { QuesitaService } from '../core/service'
import type { AppSettings } from '../core/settings'
import type { BackupInfo } from '../db/backups'
import type { DataPaths } from '../main/paths'

export interface AppInfo {
  version: string
  schemaVersion: number
  paths: DataPaths
  logFile: string
  /** Copia creata prima dell'ultima migrazione, se avvenuta in questo avvio. */
  preMigrationBackup: string | null
  platform: string
}

export interface AppMethods {
  appInfo(): AppInfo
  getSettings(): AppSettings
  updateSettings(patch: Partial<AppSettings>): AppSettings
  listBackups(): BackupInfo[]
  createBackup(): BackupInfo
  /** Chiede dove salvare una copia del database. Restituisce null se l'utente annulla. */
  exportDatabase(): Promise<string | null>
  openDataFolder(): Promise<void>
}

type ServiceApi = { [K in keyof QuesitaService]: QuesitaService[K] }
export type Api = ServiceApi & AppMethods
export type ApiMethod = keyof Api

export interface ApiError {
  message: string
  code: 'validation' | 'not_found' | 'conflict' | 'internal'
  fields: Record<string, string>
}

export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: ApiError }

export const IPC_CHANNEL = 'quesita:call'
