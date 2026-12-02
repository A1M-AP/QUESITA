import { app, BrowserWindow, dialog, ipcMain, net, shell } from 'electron'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createService } from '../core/service'
import { UserFacingError, fromZodError } from '../core/errors'
import { ZodError } from 'zod'
import { openDatabase, backupTo, timestampForFile, type OpenResult } from '../db/database'
import { SqliteRepository } from '../db/sqliteRepository'
import { SettingsStore } from '../db/settingsStore'
import { autoBackupIfDue, createBackup, listBackups } from '../db/backups'
import { resolveDataPaths } from './paths'
import { SqliteImportStore } from '../db/importStore'
import { createImportService } from '../core/import/service'
import { readImportFile, readSolutionsFile } from './importFiles'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createLogger } from './log'
import { SqliteVerificationStore } from '../db/verificationStore'
import { createVerificationService } from '../core/verification/service'
import { basicVerifier } from '../core/verification/basicVerifier'
import { createRunner, type Runner } from './verificationRunner'
import { IPC_CHANNEL, type ApiResult, type AppMethods } from '../shared/api'
import { createSecretStore } from './secretStore'
import { SqliteAiUsageStore } from '../db/aiUsageStore'
import { createCloudAi, estimateCloud, scopeOf } from '../core/ai/cloudVerifier'
import { createAiSettingsService } from '../core/ai/settingsService'
import { PROTECTED_SETTINGS, usesCloudAi, usesLocalAi } from '../core/settings'
import type { Verifier } from '../core/verification/types'

const here = fileURLToPath(new URL('.', import.meta.url))

const paths = resolveDataPaths({ env: process.env, appDataDir: app.getPath('appData') })
// Cache e dati di Chromium restano nella cartella dati, mai accanto all'exe.
app.setPath('userData', join(paths.root, 'electron'))
const log = createLogger(paths.logs)

// Una sola istanza alla volta, per non aprire lo stesso database due volte.
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let opened: OpenResult | null = null
let mainWindow: BrowserWindow | null = null
let runner: Runner | null = null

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
  const cloud = createCloudAi({
    settings: () => settings.get(),
    secrets,
    usage: aiUsage,
    isOnline: () => net.isOnline()
  })
  // Verificatori in ordine di preferenza, secondo le impostazioni correnti.
  const verification = createVerificationService(new SqliteVerificationStore(db), repository, {
    verifiers: () => {
      const s = settings.get()
      const ai: Verifier[] = []
      if (usesLocalAi(s.aiMode)) ai.push(cloud.localVerifier)
      if (usesCloudAi(s.aiMode)) ai.push(cloud.verifier)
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
  const importStore = new SqliteImportStore(db)
  const imports = createImportService(importStore, repository, { onImported: (ids) => enqueue(ids, 'importazione') })

  const recovered = verification.recover()
  if (recovered.requeued || recovered.backfilled) {
    log.info(`Coda di verifica ripresa: ${recovered.requeued} lavori interrotti, ${recovered.backfilled} domande accodate`)
  }
  ai.guardBulk()
  runner.kick()

  const appMethods: AppMethods = {
    appInfo: () => ({
      version: app.getVersion(),
      schemaVersion: result.currentVersion,
      paths,
      logFile: log.file,
      preMigrationBackup: result.preMigrationBackup,
      platform: process.platform
    }),
    getSettings: () => settings.get(),
    updateSettings: (patch) => {
      // Provider e chiavi si modificano solo con i metodi dedicati, che applicano i controlli.
      const clean = { ...(patch as Record<string, unknown>) }
      for (const k of PROTECTED_SETTINGS) delete clean[k]
      return settings.update(clean)
    },
    listBackups: () => listBackups(paths.backups),
    createBackup: () => createBackup(db, paths.backups, 'manuale'),
    exportDatabase: async () => {
      const choice = await dialog.showSaveDialog(mainWindow!, {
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
      const choice = await dialog.showOpenDialog(mainWindow!, {
        title: 'Scegli il file da importare',
        properties: ['openFile'],
        filters: [
          { name: 'Domande (CSV o PDF)', extensions: ['csv', 'pdf', 'txt'] },
          { name: 'CSV', extensions: ['csv', 'txt'] },
          { name: 'PDF', extensions: ['pdf'] }
        ]
      })
      if (choice.canceled || !choice.filePaths[0]) return null
      const file = await readImportFile(choice.filePaths[0])
      const previous = imports.findPrevious(paniereId, file.fileSha256)
      if (previous) {
        file.report.notes.unshift(
          `Questo file è già stato importato in questo paniere il ${new Date(previous.committedAt ?? previous.createdAt).toLocaleDateString('it-IT')}: le domande già presenti sono segnalate come duplicati.`
        )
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
        archiveOriginal: archiveOriginal === true
      })
      if (archiveOriginal === true) {
        const name = `${file.fileSha256}.${file.fileKind}`
        await mkdir(paths.archive, { recursive: true })
        const target = join(paths.archive, name)
        if (!existsSync(target)) await copyFile(choice.filePaths[0], target)
        importStore.setStoredFile(view.batch.id, name)
      }
      log.info(`Bozza di importazione creata (${file.fileKind}, ${file.candidates.length} elementi)`)
      return imports.get(view.batch.id)
    },
    importAddSolutionsFile: async (id) => {
      imports.get(id)
      const choice = await dialog.showOpenDialog(mainWindow!, {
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
    importCommit: (id) => {
      const r = imports.commit(id)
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
    aiDiscoverLocal: () => ai.discoverLocal(),
    aiVerifyPending: async () => {
      const n = ai.verifyPending()
      runner?.kick()
      return n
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
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(() => {
  log.info(`Avvio QUESITA ${app.getVersion()} (cartella dati: modalità ${paths.mode})`)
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
  try {
    opened?.db.close()
  } catch (e) {
    log.error('Chiusura del database non riuscita', e)
  }
})
