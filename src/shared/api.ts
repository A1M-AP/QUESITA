/**
 * Contratto IPC tra interfaccia (renderer) e processo principale.
 * Solo tipi: nessun codice Node arriva al renderer.
 */
import type { Exam } from '../core/model'
import type { QuesitaService } from '../core/service'
import type { AppSettings } from '../core/settings'
import type { BuiltinStatus } from '../core/ai/builtinModels'
import type { BackupInfo } from '../db/backups'
import type { DataPaths } from '../main/paths'
import type { ImportService } from '../core/import/service'
import type { CsvRole } from '../core/import/types'
import type { CandidateEdit } from '../core/import/service'
import type { QuestionVerificationView } from '../core/verification/service'
import type { ManualReviewInput, QueueSummary } from '../core/verification/types'
import type { AiSettingsService } from '../core/ai/settingsService'
import type { AppliedOperation, BackupCheck } from '../db/restore'
import type { SEARCH_PROVIDER_INFO, SearchProviderId, SearchResult, SearchSettings } from '../core/search/service'
import type { NewQuizInput, QuestionFilter, QuizAnswerInput, QuizProgress, QuizSession, QuizSource, QuizView, StudyDay, StudyItem } from '../core/quiz/types'
import type { AiMode, ProviderKind } from '../core/settings'
import type { Lesson, LessonInput } from '../core/lessons/service'
import type { SearchHit, SubjectStats, TimerEntry, WrongQuestion } from '../db/statsStore'

export interface DashboardSubject {
  id: string
  name: string
  courseId: string
  courseName: string
  panieri: Array<{ id: string; name: string; questionCount: number }>
  lessons: Array<{ id: string; title: string; fileCount: number }>
  nextExam: { name: string; date: string } | null
}

export type AiStatus = Awaited<ReturnType<AiSettingsService['status']>>

export interface ProviderForm {
  id?: string
  name: string
  kind: ProviderKind
  baseUrl: string
  model: string
  enabled?: boolean
  priceInputPerM?: number | null
  priceOutputPerM?: number | null
}

export interface AiOptions {
  aiMode: AiMode
  aiFallbackToLocal: boolean
  aiDailyLimit: number
  aiBulkThreshold: number
  offlineMode: boolean
}

type ImportView = ReturnType<ImportService['get']>

export interface AppInfo {
  version: string
  schemaVersion: number
  paths: DataPaths
  logFile: string
  /** Copia creata prima dell'ultima migrazione, se avvenuta in questo avvio. */
  preMigrationBackup: string | null
  platform: string
  /** Versioni dei componenti (Electron, Chromium, Node.js) e architettura. */
  runtime: { electron: string; chrome: string; node: string; arch: string; os: string }
  /** Eseguibile portatile, installato o in sviluppo. */
  packaged: boolean
  /** Data di compilazione (ISO) e commit; vuoti se non disponibili. */
  build: { date: string; commit: string }
  /** Versione portatile (un solo .exe) invece che installata o estratta. */
  portable: boolean
  /** Modello dell'AI integrata scelto e uso della scheda video. */
  builtinAi: { model: string | null; gpu: 'auto' | 'cpu' }
  /** Ripristino o cancellazione applicati in questo avvio. */
  lastOperation: AppliedOperation | null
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
  importFromPath(paniereId: string, path: string, archiveOriginal: boolean): Promise<ImportView>
  importAddSolutionsFile(batchId: string): Promise<ImportView | null>
  importGet(batchId: string): ImportView
  importListDrafts(): ReturnType<ImportService['listDrafts']>
  importListRecent(): ReturnType<ImportService['listRecent']>
  importUpdate(batchId: string, edits: CandidateEdit[]): ImportView
  /** Domande della bozza con divisione incerta, e se c'è un'AI locale per sistemarle. */
  importAiRepairCount(batchId: string): Promise<{ count: number; available: boolean }>
  /** L'AI locale divide domanda, opzioni e risposta delle domande incerte (solo stesse parole del file). */
  importAiRepair(batchId: string): Promise<{ view: ImportView; repaired: number; rejected: number; tried: number }>
  importSetCsvRoles(batchId: string, roles: CsvRole[]): ImportView
  importCommit(batchId: string, options?: { splitSections?: boolean }): ReturnType<ImportService['commit']>
  /** Regola "la risposta X è sempre quella esatta" per le domande senza risposta; null la toglie. */
  importSetAnswerRule(batchId: string, letter: string | null): ImportView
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

  /** Configurazione AI: provider, chiavi (solo presenza e ultimi caratteri), consenso, utilizzo e stime. */
  aiStatus(): Promise<AiStatus>
  aiUpdateOptions(patch: Partial<AiOptions>): Promise<AiStatus>
  aiSaveProvider(input: ProviderForm): Promise<AiStatus>
  aiDeleteProvider(id: string): Promise<AiStatus>
  aiMoveProvider(id: string, dir: 'up' | 'down'): Promise<AiStatus>
  /** La chiave va solo dall'interfaccia al processo principale, mai indietro. */
  aiSetKey(id: string, key: string): Promise<AiStatus>
  aiDeleteKey(id: string): Promise<AiStatus>
  aiSetConsent(id: string, given: boolean): Promise<AiStatus>
  aiTestProvider(id: string): Promise<{ ok: boolean; message: string; model: string }>
  /** Modelli offerti dal servizio (API compatibili), per scegliere un nome preciso. */
  aiListModels(id: string): Promise<string[]>
  /** AI integrata (modello .gguf eseguito dentro l'app). */
  builtinAiStatus(): Promise<BuiltinStatus>
  builtinAiChooseFile(): Promise<BuiltinStatus | null>
  /** Apre in Esplora file la cartella dei modelli (creandola se manca). */
  builtinAiOpenFolder(): Promise<void>
  /** Apre nel programma predefinito il file del catalogo dei modelli (JSON modificabile a mano). */
  builtinAiOpenCatalog(): Promise<void>
  /** Aggiunge un modello al catalogo dei modelli da scaricare (stesso controllo delle voci scritte a mano). */
  builtinAiCatalogAdd(entry: { name: string; file: string; url: string; note?: string }): Promise<BuiltinStatus>
  /** Copia i modelli dalla cartella usata prima (profilo utente) alla cartella dati attuale. */
  builtinAiCopyPrevious(): Promise<BuiltinStatus>
  builtinAiDownload(id: string): Promise<BuiltinStatus>
  builtinAiCancelDownload(): Promise<BuiltinStatus>
  builtinAiSelect(file: string | null): Promise<BuiltinStatus>
  builtinAiRemove(file: string): Promise<BuiltinStatus>
  builtinAiTest(): Promise<{ ok: boolean; message: string; model: string }>
  /** Servizi AI locali rilevati su questo computer e modelli installati. */
  aiDiscoverLocal(): Promise<Array<{ name: string; baseUrl: string; reachable: boolean; models: string[] }>>
  quizCreate(input: NewQuizInput): QuizView
  quizGet(sessionId: string): QuizView
  quizAnswer(sessionId: string, itemId: string, answer: QuizAnswerInput): QuizView
  quizFinish(sessionId: string): QuizView
  quizList(limit?: number): QuizSession[]
  quizDelete(sessionId: string): void
  quizProgress(): QuizProgress
  searchStatus(): SearchStatus
  searchUpdate(patch: Partial<SearchSettings>): SearchStatus
  searchSetBraveKey(key: string): SearchStatus
  searchDeleteBraveKey(): SearchStatus
  /** Cerca fonti per il testo della domanda con i servizi attivati dall'utente. */
  searchForQuestion(questionId: string): Promise<{ query: string; results: SearchResult[]; errors: string[] }>
  quizSourceCounts(paniereIds: string[], keyword?: string): Record<QuizSource, number>
  /** Lettura: domande con la risposta esatta indicata dalla fonte. */
  studyList(filter: QuestionFilter): { items: StudyItem[]; total: number; truncated: boolean }
  questionSetMarked(questionId: string, marked: boolean): void
  /** Azzera affrontate/sbagliate (e se richiesto le preferite) per i panieri indicati, o per tutti. */
  quizResetProgress(input: { paniereIds?: string[]; progress?: boolean; marks?: boolean }): number

  /** Controlla una copia della cartella dei backup (per nome file). */
  backupInspect(name: string): BackupCheck & { name: string }
  /** Sceglie una copia esterna, la controlla e la copia nella cartella dei backup. null se annullato. */
  backupImportFile(): Promise<(BackupCheck & { name: string }) | null>
  /** Programma il ripristino della copia indicata e riavvia l'app. */
  backupRestore(name: string): void
  /** Cancella una categoria di dati locali. */
  dataClear(what: 'verifications' | 'quiz' | 'aiUsage' | 'archive'): void
  /** Programma la cancellazione di tutti i dati (con copia di sicurezza) e riavvia l'app. */
  dataDeleteAll(): void

  /** Materie con i loro panieri e lezioni, per la dashboard. */
  dashboardSubjects(): DashboardSubject[]
  /** Tutti gli esami, con materia e corso, per le sezioni Esami e Calendario. */
  examsAll(): ExamWithPath[]
  lessonList(subjectId: string): Lesson[]
  lessonCreate(input: LessonInput): Lesson
  lessonUpdate(id: string, input: { title: string; notes: string }): Lesson
  lessonDelete(id: string): void
  lessonMove(id: string, direction: 'up' | 'down'): void
  /** Sceglie uno o più file (di qualsiasi tipo) e li copia nella lezione. null se annullato. */
  lessonAddFiles(lessonId: string): Promise<Lesson | null>
  lessonAddPaths(lessonId: string, paths: string[]): Promise<Lesson>
  /** Apre il file con il programma predefinito; i file eseguibili vengono solo mostrati nella cartella. */
  lessonOpenFile(fileId: string): Promise<'opened' | 'shown'>
  lessonShowFile(fileId: string): void
  lessonDeleteFile(fileId: string): Lesson

  /** Piano di studio per ogni esame in programma: domande da fare al giorno per arrivare pronti. */
  studyPlan(): StudyPlanItem[]
  /** Risposte date per giorno (data locale), per calendario e statistiche. */
  studyDays(fromDay: string): StudyDay[]
  /** Apre le impostazioni Voce di Windows (per aggiungere la voce italiana). */
  openSpeechSettings(): Promise<void>
  /** Abbina un file delle soluzioni alle domande senza risposta di un paniere. null se annullato. */
  paniereApplySolutions(paniereId: string): Promise<{ missing: number; answered: number; unmatched: number; solutions: number } | null>
  /**
   * Domande del paniere con la risposta assegnata dalla regola del documento ("la A è sempre esatta").
   * Con apply = true toglie quelle risposte (le domande tornano senza risposta).
   */
  paniereRuleAnswers(paniereId: string, apply: boolean): { count: number; removed: number }
  /** Domande senza risposta del paniere, servizi di ricerca attivi e AI disponibile, prima di "Trova le risposte con l'AI". */
  aiAnswersInfo(paniereId: string): Promise<AiAnswersInfo>
  /** Avvia la ricerca delle risposte con l'AI (in background). */
  aiAnswersStart(paniereId: string): Promise<AiAnswersStatus>
  aiAnswersStatus(): AiAnswersStatus
  aiAnswersCancel(): void
  /** Accoda per l'AI le domande non ancora valutate dall'AI o dall'utente. */
  aiVerifyPending(): Promise<number>

  /** Statistiche dal giorno indicato: per materia (con settimane), domande più sbagliate, minuti di studio. */
  statsOverview(fromDay?: string): { subjects: SubjectStats[]; mostWrong: WrongQuestion[]; minutesByDay: Array<{ day: string; minutes: number }> }
  questionNoteGet(questionId: string): string
  /** Testo vuoto = nota eliminata. */
  questionNoteSet(questionId: string, text: string): void
  timerSave(input: { subjectId: string | null; label: string; startedAt: string; minutes: number }): TimerEntry
  timerList(fromDay?: string): TimerEntry[]
  timerDelete(id: string): void
  /** Cerca in domande, panieri, corsi, materie, lezioni, esami e impegni. */
  globalSearch(term: string): SearchHit[]
  /** Salva l'agenda (ed eventualmente gli esami) in un file .ics. null se annullato. */
  agendaExportIcs(withExams?: boolean): Promise<string | null>
  /** Legge un file .ics e aggiunge gli impegni nuovi. null se annullato. */
  agendaImportIcs(): Promise<{ imported: number; duplicates: number; skipped: number } | null>
  /** Esporta le domande di un paniere (o di tutti) in PDF o CSV per Excel. null se annullato. */
  exportQuestions(input: { paniereId?: string | null; format: 'pdf' | 'csv'; withAnswers?: boolean; answersAtEnd?: boolean }): Promise<string | null>
  /** Esporta lo storico delle sessioni in CSV per Excel. null se annullato. */
  exportResults(): Promise<string | null>
  /** Sceglie la cartella in più per le copie (es. OneDrive) e vi salva subito una copia. null se annullato. */
  backupMirrorChoose(): Promise<AppSettings | null>
  backupMirrorClear(): AppSettings
  backupMirrorNow(): BackupInfo | null
  backupMirrorList(): BackupInfo[]
  /** Porta una copia della cartella esterna tra le copie di QUESITA, pronta da ripristinare. */
  backupMirrorImport(name: string): Promise<BackupCheck & { name: string }>
  /** Schermo intero (simulazione d'esame). Restituisce lo stato attuale. */
  setFullScreen(on: boolean): boolean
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

export interface AiAnswersInfo {
  missing: number
  perRun: number
  /** Servizi di ricerca attivi (nomi). */
  search: string[]
  /** Dove andrà la richiesta: AI cloud (nome del provider) o locale; null se nessuna AI è disponibile. */
  ai: { scope: 'cloud' | 'local'; reason: string } | null
  /** Stima del costo per l'AI cloud, se nota. */
  cost: number | null
  searchesLeft: number
}

export interface AiAnswersStatus {
  running: boolean
  paniereId: string | null
  total: number
  done: number
  found: number
  skipped: number
  cancelled: boolean
  message: string
  provider: string
  results: Array<{ questionId: string; text: string; answer: string; confidence: number; sources: Array<{ title: string; url: string }> }>
}

export interface SearchStatus {
  settings: SearchSettings
  offline: boolean
  today: number
  encryption: { available: boolean; reason?: string }
  braveKeyHint: string | null
  enabled: SearchProviderId[]
  providers: typeof SEARCH_PROVIDER_INFO
}

export interface ExamWithPath extends Exam {
  subjectName: string
  courseId: string
  courseName: string
}

export interface StudyPlanItem {
  examId: string
  examName: string
  date: string
  subjectId: string
  subjectName: string
  paniereIds: string[]
  daysLeft: number
  /** Domande con risposta nei panieri della materia. */
  eligible: number
  /** Giuste l'ultima volta. */
  mastered: number
  remaining: number
  perDay: number
}
