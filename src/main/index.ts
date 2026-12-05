import { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, net, Notification, shell } from 'electron'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { DRAG_ICON_DATA_URL } from './dragIcon'
import { fileURLToPath } from 'node:url'
import { createService } from '../core/service'
import { UserFacingError, fromZodError, notFound as notFoundError } from '../core/errors'
import { ZodError } from 'zod'
import { openDatabase, backupTo, timestampForFile, transaction, type OpenResult } from '../db/database'
import { SqliteRepository } from '../db/sqliteRepository'
import { SettingsStore } from '../db/settingsStore'
import { autoBackupIfDue, createBackup, listBackups, pruneAutomaticBackups } from '../db/backups'
import { SqliteStatsStore } from '../db/statsStore'
import { addDays, dueEventReminders, parseIcs, toIcs } from '../core/agenda'
import { questionsCsv, questionsHtml, resultsCsv, type ExportQuestion } from '../core/exporting'
import { quizScore } from '../core/quiz/types'
import { resolveDataPaths } from './paths'
import { SqliteImportStore } from '../db/importStore'
import { createImportService } from '../core/import/service'
import { withoutAnswerRule } from '../core/import/textParser'
import { readImportFile, readSolutionsFile } from './importFiles'
import { answersForExisting } from '../core/import/solutions'
import { questionsWithRuleAnswer } from '../core/import/ruleAnswers'
import type { ImportCandidate } from '../core/import/types'
import { applyAiRepair, MAX_AI_REPAIRS, needsAiRepair, repairUserMessage, REPAIR_SYSTEM, retryUserMessage } from '../core/import/aiRepair'
import { AGENDA_KIND_LABEL } from '../core/model'
import { copyFile, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createLogger } from './log'
import { SqliteVerificationStore } from '../db/verificationStore'
import { createVerificationService } from '../core/verification/service'
import { basicVerifier } from '../core/verification/basicVerifier'
import { createRunner, type Runner } from './verificationRunner'
import { IPC_CHANNEL, type ApiResult, type AppMethods } from '../shared/api'
import { createSecretStore } from './secretStore'
import { createBuiltinAi, type BuiltinAi } from './builtinAi'
import { SqliteQuizStore } from '../db/quizStore'
import { createQuizService } from '../core/quiz/service'
import { applyPendingOperation, inspectBackup, scheduleReset, scheduleRestore, type AppliedOperation } from '../db/restore'
import { IMPORTED_PREFIX } from '../db/backups'
import { readdirSync } from 'node:fs'
import { SqliteAiUsageStore } from '../db/aiUsageStore'
import { createCloudAi, estimateCloud, localDay, scopeOf } from '../core/ai/cloudVerifier'
import { createAiSettingsService } from '../core/ai/settingsService'
import { PROTECTED_SETTINGS, usesCloudAi, usesLocalAi } from '../core/settings'
import { createSearchService, SEARCH_PROVIDER_INFO, searchSettings } from '../core/search/service'
import type { Verifier } from '../core/verification/types'
import { SqliteLessonStore } from '../db/lessonStore'
import { createLessonService, isRiskyFile, LESSON_FILE_MAX_BYTES, LESSON_FILES_PER_ADD, sanitizeFileName } from '../core/lessons/service'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import os from 'node:os'

declare const __BUILD_DATE__: string
declare const __BUILD_COMMIT__: string
import { createAiAnswers } from './aiAnswers'
import { httpsFetch } from './httpFetch'
import { ESTIMATED_TOKENS_PER_REQUEST } from '../core/ai/prompt'

const here = fileURLToPath(new URL('.', import.meta.url))

// Cartella che contiene il profilo utente (%APPDATA%). QUESITA_PROFILE_DIR serve solo ai test: Electron ignora
// la variabile APPDATA, quindi senza questa non si può provare la copia dei dati senza toccare il profilo vero.
const profileParent = process.env.QUESITA_PROFILE_DIR || app.getPath('appData')
const paths = resolveDataPaths({
  env: process.env,
  appDataDir: profileParent,
  exeDir: app.isPackaged ? dirname(process.execPath) : undefined
})
// Cache e dati di Chromium restano nella cartella dati, mai accanto all'exe.
app.setPath('userData', join(paths.root, 'electron'))
const log = createLogger(paths.logs)
if (paths.copiedFrom) log.info(`Versione portatile: dati copiati dal profilo utente in ${paths.root}`)
if (paths.portableFallback) log.info(`Versione portatile: la cartella accanto all'exe non è scrivibile, si usa il profilo utente`)

// Una sola istanza alla volta, per non aprire lo stesso database due volte.
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let opened: OpenResult | null = null
let mainWindow: BrowserWindow | null = null
let builtin: BuiltinAi | null = null

/**
 * Solo per i test automatici: con QUESITA_TEST_SAVE_DIR (cartella assoluta) i salvataggi vanno lì senza finestra,
 * con QUESITA_TEST_OPEN_FILE (file assoluto) le aperture di un file usano quel file. Senza variabili: finestre normali.
 */
const testSaveDir = process.env.QUESITA_TEST_SAVE_DIR
const testOpenFile = process.env.QUESITA_TEST_OPEN_FILE
async function askSave(opts: Electron.SaveDialogOptions): Promise<{ canceled: boolean; filePath?: string }> {
  if (testSaveDir && isAbsolute(testSaveDir)) return { canceled: false, filePath: join(testSaveDir, basename(opts.defaultPath ?? 'file')) }
  return dialog.showSaveDialog(mainWindow!, opts)
}
async function askOpen(opts: Electron.OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }> {
  if (testOpenFile && isAbsolute(testOpenFile) && opts.properties?.includes('openFile')) return { canceled: false, filePaths: [testOpenFile] }
  return dialog.showOpenDialog(mainWindow!, opts)
}
let runner: Runner | null = null
let lastOperation: AppliedOperation | null = null

/** Riavvia l'app (anche nella versione portable, rilanciando l'exe originale). */
function restartApp(): void {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  app.relaunch(portable ? { execPath: portable, args: [] } : undefined)
  app.quit()
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'QUESITA',
    backgroundColor: '#f6f7f9',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true
    }
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  // F11 attiva o disattiva lo schermo intero; Esc ne esce (la pagina riceve comunque il tasto).
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !mainWindow) return
    if (input.key === 'F11') {
      event.preventDefault()
      mainWindow.setFullScreen(!mainWindow.isFullScreen())
    } else if (input.key === 'Escape' && mainWindow.isFullScreen()) {
      mainWindow.setFullScreen(false)
    }
  })

  // Nessuna navigazione esterna dentro l'app: i link si aprono nel browser solo se https.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault()
  })

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(here, '../renderer/index.html'))
  }
}

function toResult(e: unknown): ApiResult<never> {
  if (e instanceof ZodError) e = fromZodError(e)
  if (e instanceof UserFacingError) {
    return { ok: false, error: { message: e.message, code: e.code, fields: e.fields } }
  }
  log.error('Errore interno durante una richiesta', e)
  return {
    ok: false,
    error: {
      message: 'Si è verificato un errore imprevisto. I dati salvati non sono stati modificati.',
      code: 'internal',
      fields: {}
    }
  }
}

function registerIpc(result: OpenResult): void {
  const db = result.db
  const repository = new SqliteRepository(db)
  const settings = new SettingsStore(db)
  const isPaused = () => settings.get().verificationPaused
  const aiUsage = new SqliteAiUsageStore(db)
  const secrets = createSecretStore(paths.secrets, { allowWeakBackend: !app.isPackaged })
  builtin = createBuiltinAi({
    dir: paths.models,
    previousDir: join(profileParent, 'QUESITA', 'modelli-ai'),
    selected: () => settings.get().builtinAiModel,
    gpu: () => settings.get().builtinAiGpu,
    log,
    fetch: (url, init) => net.fetch(String(url), init as never)
  })
  const builtinAi = builtin
  const cloud = createCloudAi({
    settings: () => settings.get(),
    secrets,
    usage: aiUsage,
    isOnline: () => net.isOnline(),
    builtin: { ready: () => builtinAi.ready(), chat: builtinAi.chat, model: () => settings.get().builtinAiModel }
  })
  // Verificatori in ordine di preferenza, secondo le impostazioni correnti.
  const verificationStore = new SqliteVerificationStore(db)
  const verification = createVerificationService(verificationStore, repository, {
    verifiers: () => {
      const s = settings.get()
      // Prima il cloud (se pronto), poi l'AI locale (integrata o servizio sul PC), poi i controlli locali.
      const ai: Verifier[] = []
      if (usesCloudAi(s.aiMode)) ai.push(cloud.verifier)
      if (usesLocalAi(s.aiMode)) ai.push(cloud.localVerifier)
      if (ai.length === 0) return [basicVerifier]
      return s.aiFallbackToLocal ? [...ai, basicVerifier] : ai
    },
    isPaused,
    // I modelli locali possono essere lenti su un PC senza scheda grafica dedicata.
    timeoutMs: 180_000
  })
  runner = createRunner(verification, isPaused, (e) => log.error('Errore nella coda di verifica', e))
  const ai = createAiSettingsService({
    settings,
    secrets,
    cloud,
    verification,
    log,
    usage: aiUsage,
    isOnline: () => net.isOnline(),
    estimate: (n) => estimateCloud(n, settings.get().aiProviders.find((p) => scopeOf(p) === 'cloud' && cloud.providerState(p).ready))
  })
  const BRAVE_KEY = 'search:brave'
  const search = createSearchService({
    fetch: httpsFetch as typeof fetch,
    settings: () => settings.get().search,
    offline: () => settings.get().offlineMode || !net.isOnline(),
    braveKey: () => secrets.get(BRAVE_KEY),
    usage: {
      today: () => {
        const u = settings.get().searchUsage
        return u.day === localDay(new Date()) ? u.count : 0
      },
      add: () => {
        const day = localDay(new Date())
        const u = settings.get().searchUsage
        settings.update({ searchUsage: { day, count: (u.day === day ? u.count : 0) + 1 } })
      }
    }
  })
  const aiAnswers = createAiAnswers({
    questions: (paniereId) =>
      repository
        .listQuestions({ search: '', paniereId, limit: 100_000 })
        .map((q) => repository.getQuestion(q.id))
        .filter((q): q is NonNullable<typeof q> => q !== null),
    save: (q, a) =>
      repository.updateQuestion(q.id, {
        paniereId: q.paniereId,
        kind: q.kind,
        text: q.text,
        originalAnswerText: q.kind === 'open' ? a.text : q.originalAnswerText,
        notes: q.notes,
        options: q.options.map((o, i) => ({ text: o.text, isOriginalCorrect: q.kind === 'multiple_choice' ? a.correct.includes(i) : o.isOriginalCorrect }))
      }),
    addFlag: (id, flag) => verificationStore.setImportFlag(id, flag),
    search: (query) => search.search(query),
    chat: (system, user, signal) => cloud.chat(system, user, signal),
    onSaved: (ids) => enqueue(ids, 'risposta AI'),
    log
  })
  const searchStatus = () => {
    const s = settings.get()
    return {
      settings: s.search,
      offline: s.offlineMode,
      today: s.searchUsage.day === localDay(new Date()) ? s.searchUsage.count : 0,
      encryption: secrets.status(),
      braveKeyHint: secrets.hint(BRAVE_KEY),
      enabled: search.enabled(),
      providers: SEARCH_PROVIDER_INFO
    }
  }
  const addLessonFiles = async (lessonId: string, sources: string[]) => {
    if (sources.length > LESSON_FILES_PER_ADD) {
      throw new UserFacingError(`Puoi aggiungere al massimo ${LESSON_FILES_PER_ADD} file alla volta.`, 'validation')
    }
    await mkdir(lessonDir(lessonId), { recursive: true })
    const skipped: string[] = []
    for (const src of sources) {
      const info = await stat(src)
      if (!info.isFile() || info.size > LESSON_FILE_MAX_BYTES) {
        skipped.push(basename(src))
        continue
      }
      const name = sanitizeFileName(basename(src))
      const storedName = `${randomUUID().slice(0, 8)}-${name}`
      await copyFile(src, join(lessonDir(lessonId), storedName))
      lessons.addFile(lessonId, { name, storedName, sizeBytes: info.size })
    }
    log.info(`File aggiunti a una lezione: ${sources.length - skipped.length}`)
    if (skipped.length) throw new UserFacingError(`Non aggiunti (oltre 1 GB o non validi): ${skipped.join(', ')}`, 'validation')
    return lessons.get(lessonId)
  }
  /** Percorso di un file trascinato: deve esistere, essere un file e avere un'estensione ammessa. */
  const droppedFile = async (path: unknown, extensions?: string[]): Promise<string> => {
    if (typeof path !== 'string' || !path || path.length > 1000 || !isAbsolute(path)) throw new UserFacingError('File non valido.', 'validation')
    const info = await stat(path).catch(() => null)
    if (!info?.isFile()) throw new UserFacingError('Si possono trascinare solo file, non cartelle.', 'validation')
    if (extensions && !extensions.includes(extname(path).slice(1).toLowerCase())) {
      throw new UserFacingError(`Formato non supportato: usa ${extensions.map((e) => e.toUpperCase()).join(', ')}.`, 'validation')
    }
    return path
  }
  const startImport = async (paniereId: string, src: string, archiveOriginal: boolean) => {
      const file = await readImportFile(src)
      const previous = imports.findPrevious(paniereId, file.fileSha256)
      if (previous) {
        file.report.notes.unshift(
          `Questo file è già stato importato in questo paniere il ${new Date(previous.committedAt ?? previous.createdAt).toLocaleDateString('it-IT')}: le domande già presenti sono segnalate come duplicati.`
        )
      }
      // La regola «risposta sempre nella stessa posizione» si applica da sola solo se l'utente l'ha scelto.
      const mode = settings.get().answerRuleMode
      if (mode !== 'auto') {
        const stripped = withoutAnswerRule(file)
        file.candidates = stripped.candidates
        file.report = mode === 'never' ? { ...stripped.report, detectedAnswerRule: null } : stripped.report
      }
      const view = imports.start({
        paniereId,
        fileName: file.fileName,
        fileKind: file.fileKind,
        fileSha256: file.fileSha256,
        fileSize: file.fileSize,
        candidates: file.candidates,
        report: file.report,
        csv: file.csv,
        archiveOriginal: archiveOriginal
      })
      if (archiveOriginal) {
        const name = `${file.fileSha256}.${file.fileKind}`
        await mkdir(paths.archive, { recursive: true })
        const target = join(paths.archive, name)
        if (!existsSync(target)) await copyFile(src, target)
        importStore.setStoredFile(view.batch.id, name)
      }
      log.info(`Bozza di importazione creata (${file.fileKind}, ${file.candidates.length} elementi)`)
      return imports.get(view.batch.id)
  }
  const enqueue = (ids: string[], reason: string) => {
    try {
      const n = verification.enqueueMany(ids, reason)
      if (n > 0) {
        ai.guardBulk()
        runner?.kick()
      }
    } catch (e) {
      // La verifica non deve mai far fallire il salvataggio o l'importazione.
      log.error('Accodamento alla verifica non riuscito', e)
    }
  }
  const service = createService(repository, undefined, { onQuestionSaved: (id) => enqueue([id], 'modifica') })
  const quiz = createQuizService(new SqliteQuizStore(db), repository)
  const stats = new SqliteStatsStore(db)
  const lessons = createLessonService(new SqliteLessonStore(db), repository)
  const lessonDir = (lessonId: string) => join(paths.lessons, lessonId)
  const lessonFilePath = (f: { lessonId: string; storedName: string }) => {
    // Solo percorsi dentro la cartella delle lezioni, costruiti dall'app.
    if (basename(f.storedName) !== f.storedName || basename(f.lessonId) !== f.lessonId) throw notFoundError('File')
    return join(lessonDir(f.lessonId), f.storedName)
  }
  // Cartelle di lezioni eliminate (anche insieme alla materia o al corso): si rimuovono all'avvio.
  try {
    const known = new Set(lessons.allIds())
    for (const d of existsSync(paths.lessons) ? readdirSync(paths.lessons) : []) {
      if (!known.has(d)) void rm(join(paths.lessons, d), { recursive: true, force: true })
    }
  } catch (e) {
    log.error('Pulizia delle cartelle delle lezioni non riuscita', e)
  }
  const importStore = new SqliteImportStore(db)
  const imports = createImportService(importStore, repository, { onImported: (ids) => enqueue(ids, 'importazione') })

  const recovered = verification.recover()
  if (recovered.requeued || recovered.backfilled) {
    log.info(`Coda di verifica ripresa: ${recovered.requeued} lavori interrotti, ${recovered.backfilled} domande accodate`)
  }
  ai.guardBulk()
  runner.kick()

  /** Avvisi di Windows: esami vicini (nei giorni scelti) e impegni di oggi, ognuno una sola volta. */
  const sendReminders = () => {
    try {
      const st = settings.get()
      if (!st.examReminders || !Notification.isSupported()) return
      const today = localDay(new Date())
      const sent = new Set(st.remindersSent)
      const fresh: string[] = []
      const notify = (key: string, title: string, body: string) => {
        if (sent.has(key)) return
        fresh.push(key)
        const n = new Notification({ title, body, silent: false })
        n.on('click', () => {
          mainWindow?.show()
          mainWindow?.focus()
        })
        n.show()
      }
      for (const c of service.listCourses()) {
        for (const s of service.listSubjects(c.id)) {
          for (const e of service.listExams(s.id)) {
            if (!e.date || e.date < today) continue
            const days = Math.round((Date.parse(e.date) - Date.parse(today)) / 86_400_000)
            if (!st.reminderDays.includes(days)) continue
            notify(
              `exam:${e.id}:${e.date}:${days}`,
              days === 0 ? `Oggi: ${e.name}` : `${e.name} tra ${days} ${days === 1 ? 'giorno' : 'giorni'}`,
              `${s.name} · ${new Date(`${e.date}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}`
            )
          }
        }
      }
      // Impegni senza promemoria scelto: un avviso al mattino del giorno stesso.
      for (const ev of service.listAgenda(today, today)) {
        if (ev.reminderMinutes !== null) continue
        notify(
          `event:${ev.id}:${ev.date}:${ev.startTime ?? ''}`,
          `Oggi: ${ev.title}`,
          `${AGENDA_KIND_LABEL[ev.kind]}${ev.startTime ? ` alle ${ev.startTime}` : ''}${ev.location ? ` · ${ev.location}` : ''}`
        )
      }
      // Impegni con promemoria: avviso con l'anticipo scelto (fino a una settimana prima).
      for (const ev of dueEventReminders(service.listAgenda(today, addDays(today, 8)), new Date())) {
        const when = ev.date === today ? (ev.startTime ? `oggi alle ${ev.startTime}` : 'oggi') : `${new Date(`${ev.date}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${ev.startTime ? ` alle ${ev.startTime}` : ''}`
        notify(
          `remind:${ev.id}:${ev.date}:${ev.reminderMinutes}`,
          `${AGENDA_KIND_LABEL[ev.kind]}: ${ev.title}`,
          `${when}${ev.location ? ` · ${ev.location}` : ''}`
        )
      }
      if (fresh.length) {
        settings.update({ remindersSent: [...st.remindersSent, ...fresh].slice(-300) })
        log.info(`Promemoria mostrati: ${fresh.length}`)
      }
    } catch (e) {
      log.error('Promemoria non riusciti', e)
    }
  }
  setTimeout(sendReminders, 8_000)
  // Ogni minuto: i promemoria degli impegni hanno l'anticipo al minuto. Il controllo è solo locale.
  setInterval(sendReminders, 60_000)

  /** Copia di sicurezza giornaliera anche nella cartella scelta dall'utente (es. OneDrive). */
  const mirrorBackup = (force = false) => {
    const st = settings.get()
    if (!st.backupMirrorDir) return null
    if (!existsSync(st.backupMirrorDir)) {
      log.warn('Cartella delle copie esterne non raggiungibile')
      return null
    }
    try {
      const made = force ? createBackup(db, st.backupMirrorDir, 'automatica') : autoBackupIfDue(db, st.backupMirrorDir, st.keepBackups)
      if (force) pruneAutomaticBackups(st.backupMirrorDir, st.keepBackups)
      if (made) log.info('Copia di sicurezza salvata nella cartella esterna')
      return made
    } catch (e) {
      log.error('Copia nella cartella esterna non riuscita', e)
      if (force) throw new UserFacingError('Non riesco a scrivere nella cartella scelta. Controlla che esista e che sia scrivibile.', 'conflict')
      return null
    }
  }
  setTimeout(() => mirrorBackup(), 20_000)
  setInterval(() => mirrorBackup(), 3 * 3_600_000)

  /** Domande da esportare (di un paniere o di tutti), con opzioni e note personali. */
  const exportRows = (paniereId: string | null): { title: string; rows: ExportQuestion[] } => {
    const panieri = paniereId ? [service.getPaniere(paniereId)] : service.listAllPanieri()
    const all = service.listAllPanieri()
    const rows: ExportQuestion[] = []
    for (const p of panieri) {
      const info = all.find((x) => x.id === p.id)
      const list = service.listQuestions({ paniereId: p.id, limit: 1000 })
      const notes = stats.notesAmong(list.map((q) => q.id))
      for (const item of [...list].reverse()) {
        const q = repository.getQuestion(item.id)
        if (!q) continue
        rows.push({
          paniereName: p.name,
          subjectName: info?.subjectName ?? '',
          kind: q.kind,
          text: q.text,
          options: q.options.map((o) => ({ text: o.text, correct: o.isOriginalCorrect })),
          answerText: q.originalAnswerText,
          note: notes.get(q.id) ?? ''
        })
      }
    }
    return { title: paniereId ? panieri[0]!.name : 'Tutte le domande', rows }
  }
  const safeName = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'QUESITA'
  /** Crea un PDF da una pagina HTML generata dall'app, in una finestra nascosta senza script. */
  const htmlToPdf = async (html: string): Promise<Buffer> => {
    const win = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } })
    try {
      await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
      // I margini li decide la pagina (@page), senza sommare quelli predefiniti.
      return await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } })
    } finally {
      win.destroy()
    }
  }

  const appMethods: AppMethods = {
    appInfo: () => ({
      version: app.getVersion(),
      schemaVersion: result.currentVersion,
      paths,
      logFile: log.file,
      preMigrationBackup: result.preMigrationBackup,
      platform: process.platform,
      runtime: {
        electron: process.versions.electron ?? '',
        chrome: process.versions.chrome ?? '',
        node: process.versions.node,
        arch: process.arch,
        os: `${os.type()} ${os.release()}`
      },
      packaged: app.isPackaged,
      build: {
        date: typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '',
        commit: typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : ''
      },
      portable: !!process.env.PORTABLE_EXECUTABLE_DIR,
      builtinAi: { model: settings.get().builtinAiModel, gpu: settings.get().builtinAiGpu },
      lastOperation
    }),
    getSettings: () => settings.get(),
    updateSettings: (patch) => {
      // Provider e chiavi si modificano solo con i metodi dedicati, che applicano i controlli.
      const clean = { ...(patch as Record<string, unknown>) }
      for (const k of PROTECTED_SETTINGS) delete clean[k]
      const next = settings.update(clean)
      applyNativeTheme(next.theme)
      return next
    },
    listBackups: () => listBackups(paths.backups),
    createBackup: () => createBackup(db, paths.backups, 'manuale'),
    exportDatabase: async () => {
      const choice = await askSave({
        title: 'Esporta una copia del database',
        defaultPath: `QUESITA-${timestampForFile()}.sqlite`,
        filters: [{ name: 'Database QUESITA', extensions: ['sqlite'] }]
      })
      if (choice.canceled || !choice.filePath) return null
      backupTo(db, choice.filePath)
      log.info('Database esportato su richiesta dell’utente')
      return choice.filePath
    },
    openDataFolder: async () => {
      const err = await shell.openPath(paths.root)
      if (err) throw new UserFacingError(`Impossibile aprire la cartella: ${err}`, 'not_found')
    },

    importChooseFile: async (paniereId, archiveOriginal) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      const choice = await askOpen({
        title: 'Scegli il file da importare',
        properties: ['openFile'],
        filters: [
          { name: 'Domande (CSV o PDF)', extensions: ['csv', 'pdf', 'txt'] },
          { name: 'CSV', extensions: ['csv', 'txt'] },
          { name: 'PDF', extensions: ['pdf'] }
        ]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      return startImport(paniereId, choice.filePaths[0], archiveOriginal === true)
    },
    /** File trascinato nella finestra: stesso percorso della scelta da dialogo. */
    importFromPath: async (paniereId, path, archiveOriginal) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      const src = await droppedFile(path, ['csv', 'pdf', 'txt'])
      return startImport(paniereId, src, archiveOriginal === true)
    },
    importAddSolutionsFile: async (id) => {
      imports.get(id)
      const choice = await askOpen({
        title: 'Scegli il file delle soluzioni',
        properties: ['openFile'],
        filters: [{ name: 'Soluzioni (PDF o testo)', extensions: ['pdf', 'txt'] }]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const file = await readSolutionsFile(choice.filePaths[0])
      const view = imports.addSolutions(id, file)
      log.info(`File delle soluzioni collegato (${file.candidates.length} elementi)`)
      return view
    },
    importGet: (id) => imports.get(id),
    importListDrafts: () => imports.listDrafts(),
    importListRecent: () => imports.listRecent(),
    importUpdate: (id, edits) => imports.update(id, edits),
    importSetCsvRoles: (id, roles) => imports.setCsvRoles(id, roles),
    importSetAnswerRule: (id, letter) => imports.setAnswerRule(id, letter),
    importAiRepairCount: async (id) => {
      const v = imports.get(id)
      const n = (v.draft?.candidates ?? []).filter(needsAiRepair).length
      const available = (await cloud.availability('local')).available || !!(await builtin?.ready())
      return { count: n, available }
    },
    importAiRepair: async (id) => {
      const v = imports.get(id)
      const todo = (v.draft?.candidates ?? []).filter(needsAiRepair).slice(0, MAX_AI_REPAIRS)
      const repaired: ImportCandidate[] = []
      let rejected = 0
      let unavailable = false
      for (const c of todo) {
        const signal = AbortSignal.timeout(180_000)
        try {
          const text = await cloud.localChat(REPAIR_SYSTEM, repairUserMessage(c), signal)
          if (text === null) {
            unavailable = true
            break
          }
          let r = applyAiRepair(c, text)
          // Un secondo tentativo, con l'indicazione di che cosa non andava.
          if (!r) {
            const again = await cloud.localChat(REPAIR_SYSTEM, retryUserMessage(c), signal)
            r = again === null ? null : applyAiRepair(c, again)
          }
          if (r) repaired.push(r)
          else rejected++
        } catch (e) {
          log.error('AI locale: divisione di una domanda non riuscita', e)
          rejected++
        }
      }
      if (unavailable && repaired.length === 0) {
        throw new UserFacingError('Nessuna AI locale disponibile: scegli un modello in Impostazioni › AI › AI integrata.', 'validation')
      }
      log.info(`AI locale in importazione: ${repaired.length} domande divise, ${rejected} proposte scartate`)
      const view = imports.applyRepairs(id, repaired)
      return { view, repaired: repaired.length, rejected, tried: todo.length }
    },
    importCommit: (id, options) => {
      const r = imports.commit(id, { splitSections: typeof options === 'object' && options !== null && options.splitSections === true })
      log.info(`Importazione completata: ${r.summary.imported} domande`)
      return r
    },

    verificationSummary: () => verification.summary(),
    verificationForQuestion: (id) => verification.getForQuestion(id),
    verificationRequest: (id) => {
      const v = verification.requestVerification(id)
      runner?.kick()
      return v
    },
    verificationManualReview: (id, input) => verification.manualReview(id, input),
    verificationSetPaused: async (paused) => {
      if (typeof paused !== 'boolean') throw new UserFacingError('Valore non valido', 'validation')
      settings.update({ verificationPaused: paused })
      log.info(paused ? 'Coda di verifica in pausa' : 'Coda di verifica ripresa')
      if (!paused) runner?.kick()
      return verification.summary()
    },
    verificationCancelQueued: async () => {
      const n = verification.cancelQueued()
      log.info(`Verifiche in attesa annullate: ${n}`)
      return verification.summary()
    },
    verificationRetryFailed: async () => {
      verification.retryFailed()
      runner?.kick()
      return verification.summary()
    },
    aiStatus: () => ai.status(),
    searchStatus,
    searchUpdate: (patch) => {
      const next = searchSettings.parse({ ...settings.get().search, ...(patch as object) })
      settings.update({ search: next })
      log.info(`Ricerca fonti: ${(['wikipedia', 'brave'] as const).filter((p) => next[p]).join(', ') || 'nessun servizio attivo'}`)
      return searchStatus()
    },
    searchSetBraveKey: (key) => {
      const k = typeof key === 'string' ? key.trim() : ''
      if (k.length < 8 || k.length > 200 || /\s/.test(k)) throw new UserFacingError('Chiave non valida', 'validation', { key: 'Chiave non valida' })
      secrets.set(BRAVE_KEY, k)
      log.info('Chiave del servizio di ricerca salvata (cifrata)')
      return searchStatus()
    },
    searchDeleteBraveKey: () => {
      secrets.delete(BRAVE_KEY)
      log.info('Chiave del servizio di ricerca eliminata')
      return searchStatus()
    },
    searchForQuestion: async (questionId) => {
      const q = typeof questionId === 'string' ? repository.getQuestion(questionId) : null
      if (!q) throw new UserFacingError('Domanda non trovata', 'not_found')
      const r = await search.search(q.text)
      log.info(`Ricerca fonti eseguita (${r.results.length} risultati)`)
      if (r.errors.length) log.warn(`Ricerca fonti: ${r.errors.length} servizi non hanno risposto`)
      return r
    },
    aiUpdateOptions: (patch) => {
      const r = ai.updateOptions(patch)
      runner?.kick()
      return r
    },
    aiSaveProvider: (input) => ai.saveProvider(input),
    aiDeleteProvider: (id) => ai.deleteProvider(id),
    aiMoveProvider: (id, dir) => ai.moveProvider(id, dir),
    aiSetKey: (id, key) => ai.setKey(id, key),
    aiDeleteKey: (id) => ai.deleteKey(id),
    aiSetConsent: (id, given) => ai.setConsent(id, given),
    aiTestProvider: (id) => ai.testProvider(id),
    aiListModels: (id) => ai.listModels(id),
    builtinAiStatus: () => builtinAi.status(),
    builtinAiOpenFolder: async () => {
      await mkdir(paths.models, { recursive: true })
      const err = await shell.openPath(paths.models)
      if (err) throw new UserFacingError(`Impossibile aprire la cartella dei modelli: ${err}`, 'not_found')
    },
    builtinAiCopyPrevious: async () => {
      // La copia (anche diversi GB) continua in background; l'avanzamento si vede dallo stato.
      void builtinAi.copyPrevious().catch((e) => log.error('AI integrata: copia dei modelli non riuscita', e))
      await new Promise((r) => setTimeout(r, 50))
      return builtinAi.status()
    },
    builtinAiOpenCatalog: async () => {
      await builtinAi.status()
      // Su Windows spesso nessun programma è associato ai .json (compare "Scegli un'app"): si usa il Blocco note.
      if (process.platform === 'win32') {
        const { spawn } = await import('node:child_process')
        const child = spawn('notepad.exe', [builtinAi.catalogPath], { detached: true, stdio: 'ignore' })
        const ok = await new Promise<boolean>((resolve) => {
          child.once('error', () => resolve(false))
          child.once('spawn', () => resolve(true))
        })
        child.unref()
        if (ok) return
      }
      const err = await shell.openPath(builtinAi.catalogPath)
      if (err) throw new UserFacingError(`Impossibile aprire il catalogo dei modelli: ${err}`, 'not_found')
    },
    builtinAiCatalogAdd: async (entry) => {
      await builtinAi.addToCatalog(entry)
      return builtinAi.status()
    },
    builtinAiChooseFile: async () => {
      const choice = await askOpen({ title: 'Scegli un modello AI (.gguf)', properties: ['openFile'], filters: [{ name: 'Modello GGUF', extensions: ['gguf'] }] })
      if (choice.canceled || !choice.filePaths[0]) return null
      const file = await builtinAi.addFile(choice.filePaths[0])
      if (!settings.get().builtinAiModel) settings.update({ builtinAiModel: file })
      return builtinAi.status()
    },
    builtinAiDownload: async (id) => {
      if (settings.get().offlineMode) throw new UserFacingError('Modalità offline attiva: il download è disattivato.', 'validation')
      await builtinAi.startDownload(String(id), (file) => {
        if (!settings.get().builtinAiModel) settings.update({ builtinAiModel: file })
      })
      return builtinAi.status()
    },
    builtinAiCancelDownload: async () => {
      builtinAi.cancelDownload()
      return builtinAi.status()
    },
    builtinAiSelect: async (file) => {
      if (file !== null) {
        const list = await builtinAi.list()
        if (typeof file !== 'string' || !list.some((m) => m.file === file)) throw new UserFacingError('Modello non trovato.', 'validation')
      }
      settings.update({ builtinAiModel: file })
      await builtinAi.unload()
      return builtinAi.status()
    },
    builtinAiRemove: async (file) => {
      if (typeof file !== 'string') throw new UserFacingError('Modello non trovato.', 'validation')
      if (settings.get().builtinAiModel === file) settings.update({ builtinAiModel: null })
      await builtinAi.remove(file)
      return builtinAi.status()
    },
    builtinAiTest: async () => {
      const p = cloud.builtinProvider()
      if (!p) throw new UserFacingError('Scegli prima un modello.', 'validation')
      return cloud.testProvider(p)
    },
    aiDiscoverLocal: () => ai.discoverLocal(),
    aiVerifyPending: async () => {
      const n = ai.verifyPending()
      runner?.kick()
      return n
    },
    examsAll: () =>
      service.listCourses().flatMap((c) =>
        service.listSubjects(c.id).flatMap((s) =>
          service.listExams(s.id).map((e) => ({ ...e, subjectName: s.name, courseId: c.id, courseName: c.name }))
        )
      ),
    studyPlan: () => {
      const today = localDay(new Date())
      const progress = quiz.progress()
      const byPaniere = new Map(progress.byPaniere.map((b) => [b.paniereId, b]))
      const exams = service.listCourses().flatMap((c) =>
        service.listSubjects(c.id).flatMap((s) => service.listExams(s.id).map((e) => ({ e, s })))
      )
      return exams
        .filter(({ e }) => e.date && e.date >= today)
        .sort((a, b) => (a.e.date! < b.e.date! ? -1 : 1))
        .map(({ e, s }) => {
          const panieri = service.listPanieri(s.id)
          let eligible = 0
          let mastered = 0
          for (const p of panieri) {
            const b = byPaniere.get(p.id)
            if (!b) continue
            eligible += b.eligible
            mastered += b.lastCorrect
          }
          const daysLeft = Math.max(0, Math.round((Date.parse(e.date!) - Date.parse(today)) / 86_400_000))
          const remaining = Math.max(0, eligible - mastered)
          return {
            examId: e.id,
            examName: e.name,
            date: e.date!,
            subjectId: s.id,
            subjectName: s.name,
            paniereIds: panieri.map((p) => p.id),
            daysLeft,
            eligible,
            mastered,
            remaining,
            perDay: remaining === 0 ? 0 : Math.ceil(remaining / Math.max(1, daysLeft))
          }
        })
    },
    studyDays: (fromDay) => quiz.studyDays(fromDay),
    statsOverview: (fromDay) => {
      const from = typeof fromDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fromDay) ? fromDay : addDays(localDay(new Date()), -56)
      return { subjects: stats.subjectStats(from), mostWrong: stats.mostWrong(15), minutesByDay: stats.minutesByDay(from) }
    },
    questionNoteGet: (id) => {
      service.getQuestion(id)
      return stats.getNote(id)?.text ?? ''
    },
    questionNoteSet: (id, text) => {
      service.getQuestion(id)
      if (typeof text !== 'string' || text.length > 4_000) throw new UserFacingError('La nota può avere al massimo 4000 caratteri.', 'validation')
      stats.setNote(id, text.trim(), new Date().toISOString())
    },
    timerSave: (input) => {
      const i = (input ?? {}) as { subjectId?: unknown; label?: unknown; startedAt?: unknown; minutes?: unknown }
      const minutes = Math.round(Number(i.minutes))
      if (!Number.isFinite(minutes) || minutes < 1) throw new UserFacingError('Serve almeno un minuto di studio per registrarlo.', 'validation')
      const subjectId = typeof i.subjectId === 'string' && i.subjectId ? i.subjectId : null
      if (subjectId) service.getSubject(subjectId)
      const startedAt = typeof i.startedAt === 'string' && !Number.isNaN(Date.parse(i.startedAt)) ? new Date(i.startedAt).toISOString() : new Date().toISOString()
      return stats.addTimer({ subjectId, label: typeof i.label === 'string' ? i.label.trim().slice(0, 120) : '', startedAt, minutes: Math.min(600, minutes) })
    },
    timerList: (fromDay) => stats.listTimer(typeof fromDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fromDay) ? fromDay : '0000-01-01'),
    timerDelete: (id) => {
      if (typeof id !== 'string' || !stats.deleteTimer(id)) throw notFoundError('Sessione di studio')
    },
    globalSearch: (term) => (typeof term === 'string' && term.trim().length >= 2 ? stats.search(term.trim().slice(0, 120), 6) : []),
    agendaExportIcs: async (withExams) => {
      const choice = await askSave({
        title: 'Esporta l’agenda',
        defaultPath: `QUESITA-agenda-${localDay(new Date())}.ics`,
        filters: [{ name: 'Calendario iCalendar', extensions: ['ics'] }]
      })
      if (choice.canceled || !choice.filePath) return null
      const exams =
        withExams === false
          ? []
          : appMethods
              .examsAll()
              .filter((e) => e.date)
              .map((e) => ({ id: e.id, name: e.name, date: e.date!, subjectName: e.subjectName, notes: e.notes }))
      await writeFile(choice.filePath, toIcs(service.listAgendaSeries(), { exams }), 'utf8')
      log.info('Agenda esportata in formato .ics')
      return choice.filePath
    },
    agendaImportIcs: async () => {
      const choice = await askOpen({
        title: 'Importa un calendario (.ics)',
        properties: ['openFile'],
        filters: [{ name: 'Calendario iCalendar', extensions: ['ics', 'ical', 'ifb', 'icalendar'] }]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const info = await stat(choice.filePaths[0])
      if (info.size > 5 * 1024 * 1024) throw new UserFacingError('Il file è troppo grande (massimo 5 MB).', 'validation')
      const parsed = parseIcs(await readFile(choice.filePaths[0], 'utf8'))
      const existing = new Set(service.listAgendaSeries().map((e) => `${e.title}|${e.date}|${e.startTime ?? ''}`))
      let imported = 0
      let duplicates = 0
      transaction(db, () => {
        for (const ev of parsed.events) {
          const key = `${ev.title}|${ev.date}|${ev.startTime ?? ''}`
          if (existing.has(key)) {
            duplicates++
            continue
          }
          existing.add(key)
          service.createAgendaEvent({ ...ev, subjectId: null })
          imported++
        }
      })
      log.info(`Calendario importato: ${imported} impegni, ${duplicates} già presenti, ${parsed.skipped} non letti`)
      return { imported, duplicates, skipped: parsed.skipped }
    },
    exportQuestions: async (input) => {
      const i = (input ?? {}) as { paniereId?: unknown; format?: unknown; withAnswers?: unknown; answersAtEnd?: unknown }
      const format = i.format === 'pdf' ? 'pdf' : 'csv'
      const { title, rows } = exportRows(typeof i.paniereId === 'string' && i.paniereId ? i.paniereId : null)
      if (rows.length === 0) throw new UserFacingError('Non ci sono domande da esportare.', 'validation')
      const choice = await askSave({
        title: format === 'pdf' ? 'Esporta in PDF' : 'Esporta per Excel',
        defaultPath: `${safeName(title)}.${format}`,
        filters: [format === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'CSV per Excel', extensions: ['csv'] }]
      })
      if (choice.canceled || !choice.filePath) return null
      const withAnswers = i.withAnswers !== false
      if (format === 'pdf') {
        await writeFile(choice.filePath, await htmlToPdf(questionsHtml(title, rows, { withAnswers, answersAtEnd: i.answersAtEnd === true })))
      } else {
        await writeFile(choice.filePath, questionsCsv(rows, withAnswers), 'utf8')
      }
      log.info(`Domande esportate (${format}, ${rows.length})`)
      return choice.filePath
    },
    exportResults: async () => {
      const sessions = quiz.listSessions(500)
      if (sessions.length === 0) throw new UserFacingError('Non ci sono ancora sessioni da esportare.', 'validation')
      const choice = await askSave({
        title: 'Esporta i risultati per Excel',
        defaultPath: `QUESITA-risultati-${localDay(new Date())}.csv`,
        filters: [{ name: 'CSV per Excel', extensions: ['csv'] }]
      })
      if (choice.canceled || !choice.filePath) return null
      await writeFile(choice.filePath, resultsCsv(sessions.map((x) => ({ ...x, score: quizScore(x) }))), 'utf8')
      return choice.filePath
    },
    backupMirrorChoose: async () => {
      const choice = await askOpen({
        title: 'Scegli la cartella per le copie di sicurezza (es. OneDrive)',
        properties: ['openDirectory', 'createDirectory']
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const dir = choice.filePaths[0]
      if (dir === paths.backups || dir.startsWith(paths.root)) {
        throw new UserFacingError('Scegli una cartella fuori dalla cartella dati di QUESITA.', 'validation')
      }
      settings.update({ backupMirrorDir: dir })
      mirrorBackup(true)
      return settings.get()
    },
    backupMirrorClear: () => settings.update({ backupMirrorDir: null }),
    backupMirrorNow: () => mirrorBackup(true),
    backupMirrorList: () => {
      const dir = settings.get().backupMirrorDir
      return dir ? listBackups(dir) : []
    },
    backupMirrorImport: (name) => {
      const dir = settings.get().backupMirrorDir
      if (!dir || typeof name !== 'string' || basename(name) !== name) throw notFoundError('Copia')
      const file = join(dir, name)
      const check = inspectBackup(file)
      if (!check.ok) throw new UserFacingError(check.problem ?? 'Copia non utilizzabile.', 'validation')
      const local = `${IMPORTED_PREFIX}${timestampForFile()}.sqlite`
      return mkdir(paths.backups, { recursive: true })
        .then(() => copyFile(file, join(paths.backups, local)))
        .then(() => ({ name: local, ...check }))
    },
    setFullScreen: (on) => {
      mainWindow?.setFullScreen(on === true)
      return mainWindow?.isFullScreen() ?? false
    },
    openSpeechSettings: async () => {
      if (process.platform === 'win32') await shell.openExternal('ms-settings:speech')
    },
    paniereApplySolutions: async (paniereId) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      const choice = await askOpen({
        title: 'Scegli il file delle soluzioni',
        properties: ['openFile'],
        filters: [{ name: 'Soluzioni (PDF o testo)', extensions: ['pdf', 'txt'] }]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const file = await readSolutionsFile(choice.filePaths[0])
      const missing = service
        .listQuestions({ paniereId, withoutAnswer: true, limit: 1000 })
        .map((q) => repository.getQuestion(q.id))
        .filter((q): q is NonNullable<typeof q> => q !== null)
      const { answers, stats } = answersForExisting(
        missing.map((q) => ({ id: q.id, kind: q.kind, text: q.text, options: q.options, notes: q.notes })),
        file.candidates
      )
      const byId = new Map(missing.map((q) => [q.id, q]))
      transaction(db, () => {
        for (const a of answers) {
          const q = byId.get(a.id)!
          repository.updateQuestion(q.id, {
            paniereId: q.paniereId,
            kind: q.kind,
            text: q.text,
            originalAnswerText: q.kind === 'open' ? a.answerText : '',
            notes: a.notes,
            options: q.options.map((o, i) => ({ text: o.text, isOriginalCorrect: a.correctPositions.includes(i) }))
          })
        }
      })
      enqueue(answers.map((a) => a.id), 'soluzioni')
      log.info(`Soluzioni applicate a un paniere: ${answers.length} risposte su ${missing.length} domande senza risposta`)
      return { missing: missing.length, answered: answers.length, unmatched: missing.length - answers.length, solutions: stats.solutions }
    },
    aiAnswersInfo: async (paniereId) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      const { missing, perRun } = aiAnswers.info(paniereId)
      const s = settings.get()
      const cloudOk = (await cloud.availability('cloud')).available
      const localState = cloudOk ? null : await cloud.availability('local')
      const provider = s.aiProviders.find((p) => scopeOf(p) === 'cloud' && cloud.providerState(p).ready)
      const cost =
        cloudOk && provider && provider.priceInputPerM !== null && provider.priceOutputPerM !== null
          ? (perRun * (ESTIMATED_TOKENS_PER_REQUEST.input + 1500) * provider.priceInputPerM + perRun * ESTIMATED_TOKENS_PER_REQUEST.output * provider.priceOutputPerM) /
            1_000_000
          : null
      const today = s.searchUsage.day === localDay(new Date()) ? s.searchUsage.count : 0
      return {
        missing,
        perRun,
        search: search.enabled().map((p) => SEARCH_PROVIDER_INFO[p].name),
        ai: cloudOk ? { scope: 'cloud' as const, reason: provider?.name ?? 'AI cloud' } : localState?.available ? { scope: 'local' as const, reason: 'AI locale' } : null,
        cost,
        searchesLeft: s.offlineMode ? 0 : Math.max(0, s.search.dailyLimit - today)
      }
    },
    aiAnswersStart: async (paniereId) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      if (search.enabled().length === 0) throw new UserFacingError('Attiva almeno un servizio in Impostazioni › Ricerca fonti (Wikipedia è gratuito e senza chiave).', 'validation')
      if (!(await cloud.availability('cloud')).available && !(await cloud.availability('local')).available) {
        throw new UserFacingError('Nessuna AI disponibile: attiva un’AI cloud o scegli un modello in Impostazioni › AI › AI integrata.', 'validation')
      }
      return aiAnswers.start(paniereId)
    },
    aiAnswersStatus: () => aiAnswers.status(),
    aiAnswersCancel: () => aiAnswers.cancel(),
    paniereRuleAnswers: (paniereId, apply) => {
      if (typeof paniereId !== 'string') throw new UserFacingError('Scegli un paniere.', 'validation')
      service.getPaniere(paniereId)
      // Tutte le domande del paniere (anche oltre le 1000 dell'elenco a pagine).
      const all = repository
        .listQuestions({ search: '', paniereId, limit: 100_000 })
        .map((q) => repository.getQuestion(q.id))
        .filter((q): q is NonNullable<typeof q> => q !== null)
      const ids = questionsWithRuleAnswer(all, (id) => verificationStore.getImportFlags(id))
      if (apply !== true) return { count: ids.length, removed: 0 }
      const byId = new Map(all.map((q) => [q.id, q]))
      transaction(db, () => {
        for (const id of ids) {
          const q = byId.get(id)!
          repository.updateQuestion(q.id, {
            paniereId: q.paniereId,
            kind: q.kind,
            text: q.text,
            originalAnswerText: q.originalAnswerText,
            notes: q.notes,
            options: q.options.map((o) => ({ text: o.text, isOriginalCorrect: false }))
          })
        }
      })
      enqueue(ids, 'modifica')
      log.info(`Tolte le risposte assegnate dalla regola del documento: ${ids.length}`)
      return { count: ids.length, removed: ids.length }
    },
    dashboardSubjects: () => {
      const today = new Date().toISOString().slice(0, 10)
      return service.listCourses().flatMap((c) =>
        service.listSubjects(c.id).map((s) => {
          const exams = service
            .listExams(s.id)
            .filter((e) => e.date && e.date >= today)
            .sort((a, b) => (a.date! < b.date! ? -1 : 1))
          return {
            id: s.id,
            name: s.name,
            courseId: c.id,
            courseName: c.name,
            panieri: service.listPanieri(s.id).map((p) => ({ id: p.id, name: p.name, questionCount: p.questionCount })),
            lessons: lessons.list(s.id).map((l) => ({ id: l.id, title: l.title, fileCount: l.files.length })),
            nextExam: exams[0] ? { name: exams[0].name, date: exams[0].date! } : null
          }
        })
      )
    },
    lessonList: (subjectId) => lessons.list(subjectId),
    lessonCreate: (input) => lessons.create(input),
    lessonUpdate: (id, input) => lessons.update(id, input),
    lessonDelete: (id) => {
      const l = lessons.get(id)
      lessons.delete(l.id)
      void rm(lessonDir(l.id), { recursive: true, force: true })
    },
    lessonMove: (id, direction) => lessons.move(id, direction),
    lessonAddFiles: async (lessonId) => {
      const l = lessons.get(lessonId)
      const choice = await askOpen({
        title: `Aggiungi file a “${l.title}”`,
        properties: ['openFile', 'multiSelections']
      })
      if (choice.canceled || choice.filePaths.length === 0) return null
      return addLessonFiles(l.id, choice.filePaths)
    },
    lessonAddPaths: async (lessonId, paths) => {
      const l = lessons.get(lessonId)
      if (!Array.isArray(paths) || paths.length === 0) throw new UserFacingError('Nessun file da aggiungere.', 'validation')
      const files: string[] = []
      for (const p of paths.slice(0, LESSON_FILES_PER_ADD + 1)) files.push(await droppedFile(p))
      return addLessonFiles(l.id, files)
    },
    lessonOpenFile: async (fileId) => {
      const f = lessons.getFile(fileId)
      const file = lessonFilePath(f)
      if (!existsSync(file)) throw new UserFacingError('Il file non si trova più nella cartella dati.', 'not_found')
      if (isRiskyFile(f.name)) {
        shell.showItemInFolder(file)
        return 'shown'
      }
      const err = await shell.openPath(file)
      if (err) throw new UserFacingError(`Impossibile aprire il file: ${err}`, 'conflict')
      return 'opened'
    },
    lessonShowFile: (fileId) => {
      const f = lessons.getFile(fileId)
      shell.showItemInFolder(lessonFilePath(f))
    },
    lessonDeleteFile: (fileId) => {
      const f = lessons.deleteFile(fileId)
      void rm(lessonFilePath(f), { force: true })
      return lessons.get(f.lessonId)
    },

    quizCreate: (input) => quiz.createSession(input),
    quizGet: (id) => quiz.getSession(id),
    quizAnswer: (id, itemId, answer) => quiz.answer(id, itemId, answer),
    quizFinish: (id) => quiz.finish(id),
    quizList: (limit) => quiz.listSessions(limit),
    quizDelete: (id) => quiz.deleteSession(id),
    quizProgress: () => quiz.progress(),
    quizSourceCounts: (paniereIds, keyword) => quiz.sourceCounts(paniereIds, keyword),
    studyList: (filter) => quiz.study(filter),
    questionSetMarked: (id, marked) => quiz.setMarked(id, marked),
    quizResetProgress: (input) => {
      const n = quiz.resetProgress(input)
      log.info(`Progressi quiz azzerati (${n} domande)`)
      return n
    },

    backupInspect: (name) => {
      const file = backupFile(name)
      return { name: basename(file), ...inspectBackup(file) }
    },
    backupImportFile: async () => {
      const choice = await askOpen({
        title: 'Scegli una copia di QUESITA da ripristinare',
        properties: ['openFile'],
        filters: [{ name: 'Database QUESITA', extensions: ['sqlite'] }]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const check = inspectBackup(choice.filePaths[0])
      if (!check.ok) throw new UserFacingError(check.problem ?? 'Copia non utilizzabile.', 'validation')
      // La copia esterna entra nella cartella dei backup: il ripristino lavora solo su file che QUESITA controlla.
      const name = `${IMPORTED_PREFIX}${timestampForFile()}.sqlite`
      await mkdir(paths.backups, { recursive: true })
      await copyFile(choice.filePaths[0], join(paths.backups, name))
      log.info('Copia esterna importata nella cartella dei backup')
      return { name, ...check }
    },
    backupRestore: (name) => {
      const check = scheduleRestore(paths.root, paths.backups, backupFile(name))
      if (!check.ok) throw new UserFacingError(check.problem ?? 'Copia non utilizzabile.', 'validation')
      log.info('Ripristino di una copia programmato: riavvio')
      setTimeout(restartApp, 300)
    },
    dataClear: (what) => {
      if (what === 'verifications') {
        transaction(db, () => {
          db.exec('DELETE FROM verifications; DELETE FROM verification_jobs;')
          db.exec("UPDATE questions SET verification_status = 'none'")
        })
        // Le domande rientrano nella coda come nuove (con le stesse protezioni sui costi).
        verification.recover()
        ai.guardBulk()
        runner?.kick()
      } else if (what === 'quiz') {
        quiz.deleteHistory()
      } else if (what === 'aiUsage') {
        db.exec('DELETE FROM ai_usage')
      } else if (what === 'archive') {
        db.exec('UPDATE import_batches SET stored_file = NULL')
        for (const f of existsSync(paths.archive) ? readdirSync(paths.archive) : []) void rm(join(paths.archive, f), { force: true })
      } else {
        throw new UserFacingError('Operazione non valida', 'validation')
      }
      log.info(`Dati cancellati su richiesta: ${what}`)
    },
    dataDeleteAll: () => {
      scheduleReset(paths.root)
      log.info('Cancellazione completa dei dati programmata: riavvio')
      setTimeout(restartApp, 300)
    },
    importCancel: (id) => {
      const batch = imports.get(id).batch
      imports.cancel(id)
      // Elimina la copia archiviata se nessun'altra importazione la usa.
      if (batch.storedFile) {
        const stillUsed = db
          .prepare("SELECT COUNT(*) n FROM import_batches WHERE stored_file = ? AND status != 'cancelled'")
          .get(batch.storedFile) as { n: number }
        if (stillUsed.n === 0) void rm(join(paths.archive, batch.storedFile), { force: true })
      }
    }
  }

  /** Solo nomi di file nella cartella dei backup: nessun percorso arbitrario dall'interfaccia. */
  function backupFile(name: unknown): string {
    if (typeof name !== 'string' || basename(name) !== name || !name.endsWith('.sqlite')) throw notFoundError('Copia')
    const file = join(paths.backups, name)
    if (!existsSync(file)) throw notFoundError('Copia')
    return file
  }

  const handlers: Record<string, (...args: unknown[]) => unknown> = {
    ...(service as unknown as Record<string, (...args: unknown[]) => unknown>),
    ...(appMethods as unknown as Record<string, (...args: unknown[]) => unknown>)
  }

  ipcMain.handle(IPC_CHANNEL, async (event, method: unknown, args: unknown) => {
    // Accetta richieste solo dalla finestra dell'app.
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      return toResult(new UserFacingError('Richiesta non autorizzata', 'conflict'))
    }
    if (typeof method !== 'string' || !Object.hasOwn(handlers, method) || !Array.isArray(args)) {
      return toResult(new UserFacingError('Operazione non disponibile', 'not_found'))
    }
    try {
      return { ok: true, value: await handlers[method]!(...args) }
    } catch (e) {
      return toResult(e)
    }
  })

  // Trascinamento di un file di una lezione fuori dall'app (Esplora file, desktop, altre app).
  const dragIcon = nativeImage.createFromDataURL(DRAG_ICON_DATA_URL)
  ipcMain.on(DRAG_CHANNEL, (event, fileId: unknown) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || typeof fileId !== 'string') return
    try {
      const file = lessonFilePath(lessons.getFile(fileId))
      if (existsSync(file)) event.sender.startDrag({ file, icon: dragIcon })
    } catch (e) {
      log.error('Trascinamento del file non riuscito', e)
    }
  })
  applyNativeTheme(settings.get().theme)
}

const DRAG_CHANNEL = 'quesita:drag'

/** Barra del titolo e menu di sistema seguono il tema dell'app. */
function applyNativeTheme(theme: string): void {
  nativeTheme.themeSource = theme === 'light' ? 'light' : theme === 'dark' || theme === 'contrast' ? 'dark' : 'system'
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

// Necessario su Windows perché le notifiche (promemoria) compaiano anche senza installatore.
if (process.platform === 'win32') app.setAppUserModelId('it.quesita.desktop')

app.whenReady().then(() => {
  log.info(`Avvio QUESITA ${app.getVersion()} (cartella dati: modalità ${paths.mode})`)
  // Ripristino o cancellazione programmati dall'utente: si applicano prima di aprire i dati.
  lastOperation = applyPendingOperation({
    dataRoot: paths.root,
    database: paths.database,
    backupDir: paths.backups,
    extraPaths: [paths.secrets, paths.archive, paths.lessons]
  })
  if (lastOperation) {
    log.info(
      `${lastOperation.action === 'restore' ? 'Ripristino' : 'Cancellazione dei dati'} ${lastOperation.error ? 'non riuscito' : 'completato'}` +
        (lastOperation.safetyBackup ? ' (copia dello stato precedente salvata)' : '')
    )
  }
  try {
    opened = openDatabase(paths.database, { backupDir: paths.backups })
    if (opened.previousVersion !== opened.currentVersion) {
      log.info(`Schema aggiornato da v${opened.previousVersion} a v${opened.currentVersion}`)
    }
  } catch (e) {
    log.error('Impossibile aprire il database', e)
    dialog.showErrorBox(
      'QUESITA non può aprire i dati',
      `${e instanceof Error ? e.message : String(e)}\n\nCartella dati: ${paths.root}\n` +
        'Nessun dato è stato eliminato. Consulta il README, sezione "Ripristino".'
    )
    app.exit(1)
    return
  }

  try {
    const keep = new SettingsStore(opened.db).get().keepBackups
    const auto = autoBackupIfDue(opened.db, paths.backups, keep)
    if (auto) log.info('Copia di sicurezza automatica creata')
  } catch (e) {
    // Una copia fallita non deve impedire l'uso dell'app, ma va registrata.
    log.error('Copia di sicurezza automatica non riuscita', e)
  }

  registerIpc(opened)
  createWindow()
})

app.on('window-all-closed', () => {
  app.quit()
})

app.on('will-quit', () => {
  runner?.stop()
  void builtin?.dispose()
  try {
    opened?.db.close()
  } catch (e) {
    log.error('Chiusura del database non riuscita', e)
  }
})
