import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface DataPaths {
  /** Cartella radice dei dati utente, separata dai file dell'applicazione. */
  root: string
  database: string
  backups: string
  logs: string
  /** Copie dei file importati, solo se l'utente sceglie di archiviarle. */
  archive: string
  lessons: string
  /** Modelli dell'AI integrata (file .gguf). */
  models: string
  /** Chiavi dei provider AI, cifrate con il gestore credenziali del sistema operativo. Mai nel database o nei backup. */
  secrets: string
  /** Come è stata scelta la cartella, per mostrarlo nelle impostazioni. */
  mode: 'variabile-ambiente' | 'portable-accanto-exe' | 'profilo-utente'
  /** Al primo avvio della portatile i dati del profilo utente sono stati copiati accanto all'exe. */
  copiedFrom?: string
  /** La cartella accanto all'exe non era scrivibile: si usa il profilo utente. */
  portableFallback?: string
}

export const PORTABLE_DATA_FOLDER = 'QUESITA-data'

/**
 * Sceglie la cartella dati, in quest'ordine:
 * 1. variabile d'ambiente QUESITA_DATA_DIR (sviluppo, test, configurazioni avanzate);
 * 2. versione portatile (un solo .exe): cartella "QUESITA-data" accanto all'exe, creata al primo avvio
 *    (con una copia dei dati già presenti nel profilo utente); versione zip: la stessa cartella, se esiste;
 * 3. %APPDATA%\QUESITA (predefinita).
 */
export function resolveDataPaths(opts: {
  env: NodeJS.ProcessEnv
  appDataDir: string
  /** Cartella dell'exe nella versione zip (non portable); assente in sviluppo. */
  exeDir?: string
  /** false: non crea la cartella della portatile (solo per i test). */
  preparePortable?: boolean
}): DataPaths {
  let root: string
  let mode: DataPaths['mode']
  let copiedFrom: string | undefined
  let portableFallback: string | undefined
  const portableDir = opts.env.PORTABLE_EXECUTABLE_DIR ?? opts.exeDir
  if (opts.env.QUESITA_DATA_DIR) {
    root = opts.env.QUESITA_DATA_DIR
    mode = 'variabile-ambiente'
  } else if (portableDir && existsSync(join(portableDir, PORTABLE_DATA_FOLDER))) {
    root = join(portableDir, PORTABLE_DATA_FOLDER)
    mode = 'portable-accanto-exe'
  } else if (opts.env.PORTABLE_EXECUTABLE_DIR && opts.preparePortable !== false) {
    const target = join(opts.env.PORTABLE_EXECUTABLE_DIR, PORTABLE_DATA_FOLDER)
    const prepared = preparePortableFolder(target, join(opts.appDataDir, 'QUESITA'))
    if (prepared.ok) {
      root = target
      mode = 'portable-accanto-exe'
      copiedFrom = prepared.copiedFrom
    } else {
      root = join(opts.appDataDir, 'QUESITA')
      mode = 'profilo-utente'
      portableFallback = target
    }
  } else {
    root = join(opts.appDataDir, 'QUESITA')
    mode = 'profilo-utente'
  }
  return {
    root,
    database: join(root, 'quesita.sqlite'),
    backups: join(root, 'backup'),
    logs: join(root, 'logs'),
    archive: join(root, 'archivio'),
    lessons: join(root, 'lezioni'),
    models: join(root, 'modelli-ai'),
    secrets: join(root, 'credenziali.json'),
    mode,
    ...(copiedFrom ? { copiedFrom } : {}),
    ...(portableFallback ? { portableFallback } : {})
  }
}

/**
 * Crea la cartella dati della portatile accanto all'exe. Se nel profilo utente ci sono già dati (una versione
 * usata prima), li copia, così niente va perso; i modelli AI (file molto grandi) non si copiano.
 * Se la cartella non si può scrivere (es. disco protetto) restituisce ok: false.
 */
export function preparePortableFolder(target: string, profileDir: string): { ok: boolean; copiedFrom?: string } {
  try {
    mkdirSync(target, { recursive: true })
    const probe = join(target, '.prova-scrittura')
    writeFileSync(probe, 'ok')
    rmSync(probe, { force: true })
  } catch {
    return { ok: false }
  }
  if (!existsSync(join(profileDir, 'quesita.sqlite')) || existsSync(join(target, 'quesita.sqlite'))) return { ok: true }
  try {
    cpSync(profileDir, target, {
      recursive: true,
      errorOnExist: false,
      force: false,
      // Modelli AI e cache di Chromium: troppo grandi o rigenerabili.
      filter: (src) => !/[\\/](modelli-ai|electron)([\\/]|$)/.test(src.slice(profileDir.length))
    })
    return { ok: true, copiedFrom: profileDir }
  } catch {
    // Copia non riuscita: la cartella si svuota e si continua con il profilo utente, senza perdere nulla.
    rmSync(target, { recursive: true, force: true })
    return { ok: false }
  }
}
