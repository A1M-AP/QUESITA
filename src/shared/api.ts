/**
 * Contratto IPC tra interfaccia (renderer) e processo principale.
 * Solo tipi: nessun codice Node arriva al renderer.
 */
import type { QuesitaService } from '../core/service'
import type { AppSettings } from '../core/settings'
import type { BackupInfo } from '../db/backups'
import type { DataPaths } from '../main/paths'
import type { ImportService } from '../core/import/service'
import type { CsvRole } from '../core/import/types'
import type { CandidateEdit } from '../core/import/service'
import type { QuestionVerificationView } from '../core/verification/service'
import type { ManualReviewInput, QueueSummary } from '../core/verification/types'

type ImportView = ReturnType<ImportService['get']>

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

  /** Apre la scelta del file e crea una bozza di importazione. null se l'utente annulla. */
  importChooseFile(paniereId: string, archiveOriginal: boolean): Promise<ImportView | null>
  importAddSolutionsFile(batchId: string): Promise<ImportView | null>
  importGet(batchId: string): ImportView
  importListDrafts(): ReturnType<ImportService['listDrafts']>
  importListRecent(): ReturnType<ImportService['listRecent']>
  importUpdate(batchId: string, edits: CandidateEdit[]): ImportView
  importSetCsvRoles(batchId: string, roles: CsvRole[]): ImportView
  importCommit(batchId: string): ReturnType<ImportService['commit']>
  importCancel(batchId: string): void

  /** Stato della coda di verifica e conteggi per stato. */
  verificationSummary(): Promise<QueueSummary>
  verificationForQuestion(questionId: string): QuestionVerificationView
  /** Accoda di nuovo la domanda, anche se non è cambiata. */
  verificationRequest(questionId: string): QuestionVerificationView
  verificationManualReview(questionId: string, input: ManualReviewInput): QuestionVerificationView
  verificationSetPaused(paused: boolean): Promise<QueueSummary>
  verificationCancelQueued(): Promise<QueueSummary>
  verificationRetryFailed(): Promise<QueueSummary>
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
