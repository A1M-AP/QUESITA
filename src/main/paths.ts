import { existsSync } from 'node:fs'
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
}

export const PORTABLE_DATA_FOLDER = 'QUESITA-data'

/**
 * Sceglie la cartella dati, in quest'ordine:
 * 1. variabile d'ambiente QUESITA_DATA_DIR (sviluppo, test, configurazioni avanzate);
 * 2. cartella "QUESITA-data" accanto all'exe (portable o versione zip), se esiste (modalità chiavetta USB);
 * 3. %APPDATA%\QUESITA (predefinita).
 */
export function resolveDataPaths(opts: {
  env: NodeJS.ProcessEnv
  appDataDir: string
  /** Cartella dell'exe nella versione zip (non portable); assente in sviluppo. */
  exeDir?: string
}): DataPaths {
  let root: string
  let mode: DataPaths['mode']
  const portableDir = opts.env.PORTABLE_EXECUTABLE_DIR ?? opts.exeDir
  if (opts.env.QUESITA_DATA_DIR) {
    root = opts.env.QUESITA_DATA_DIR
    mode = 'variabile-ambiente'
  } else if (portableDir && existsSync(join(portableDir, PORTABLE_DATA_FOLDER))) {
    root = join(portableDir, PORTABLE_DATA_FOLDER)
    mode = 'portable-accanto-exe'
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
    mode
  }
}
