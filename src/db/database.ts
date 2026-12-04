/**
 * Apertura del database SQLite locale e applicazione sicura delle migrazioni.
 * Usa il modulo integrato node:sqlite, quindi non richiede moduli nativi da compilare.
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { MIGRATIONS, type Migration } from './migrations'

export type Db = DatabaseSync

export interface OpenResult {
  db: Db
  /** Versione dello schema prima dell'apertura (0 = database nuovo). */
  previousVersion: number
  currentVersion: number
  /** Copia di sicurezza creata prima della migrazione, se necessaria. */
  preMigrationBackup: string | null
}

export class SchemaTooNewError extends Error {
  constructor(readonly found: number, readonly supported: number) {
    super(
      `Il database è stato creato da una versione più recente di QUESITA (schema ${found}, ` +
        `questa versione supporta fino allo schema ${supported}). ` +
        'Aggiorna QUESITA: i dati non sono stati modificati.'
    )
    this.name = 'SchemaTooNewError'
  }
}

export function getSchemaVersion(db: Db): number {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`)
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number | null }
  return row.v ?? 0
}

const depth = new WeakMap<Db, number>()

/**
 * Esegue fn in una transazione. Se una transazione è già aperta (per esempio un'operazione che ne apre una
 * dentro un'altra), si usa un savepoint: un errore annulla solo la parte interna e lo rilancia.
 */
export function transaction<T>(db: Db, fn: () => T): T {
  const level = depth.get(db) ?? 0
  const name = `sp${level}`
  db.exec(level === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`)
  depth.set(db, level + 1)
  try {
    const result = fn()
    db.exec(level === 0 ? 'COMMIT' : `RELEASE ${name}`)
    return result
  } catch (e) {
    db.exec(level === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`)
    throw e
  } finally {
    depth.set(db, level)
  }
}

export function applyMigrations(db: Db, migrations: Migration[] = MIGRATIONS): number {
  let version = getSchemaVersion(db)
  for (const m of migrations) {
    if (m.version <= version) continue
    if (m.rebuildsTables) db.exec('PRAGMA foreign_keys = OFF')
    try {
      transaction(db, () => {
        db.exec(m.sql)
        if (m.rebuildsTables && db.prepare('PRAGMA foreign_key_check').all().length > 0) {
          throw new Error('Controllo di integrità fallito durante la migrazione')
        }
        db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
          m.version,
          m.name,
          new Date().toISOString()
        )
      })
    } finally {
      if (m.rebuildsTables) db.exec('PRAGMA foreign_keys = ON')
    }
    version = m.version
  }
  return version
}

/** Crea una copia coerente del database (funziona anche con il database aperto). */
export function backupTo(db: Db, target: string): void {
  if (existsSync(target)) throw new Error(`Il file di destinazione esiste già: ${target}`)
  mkdirSync(dirname(target), { recursive: true })
  db.prepare('VACUUM INTO ?').run(target)
}

export function timestampForFile(d = new Date()): string {
  return d.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
}

export function openDatabase(
  file: string,
  options: { backupDir?: string; migrations?: Migration[] } = {}
): OpenResult {
  const migrations = options.migrations ?? MIGRATIONS
  const latest = migrations[migrations.length - 1]?.version ?? 0
  mkdirSync(dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA busy_timeout = 5000')

    const previousVersion = getSchemaVersion(db)
    if (previousVersion > latest) {
      throw new SchemaTooNewError(previousVersion, latest)
    }

    let preMigrationBackup: string | null = null
    if (previousVersion > 0 && previousVersion < latest) {
      const dir = options.backupDir ?? join(dirname(file), 'backup')
      preMigrationBackup = join(
        dir,
        `prima-della-migrazione-v${previousVersion}-${timestampForFile()}.sqlite`
      )
      backupTo(db, preMigrationBackup)
    }

    const currentVersion = applyMigrations(db, migrations)
    const fk = db.prepare('PRAGMA foreign_key_check').all()
    if (fk.length > 0) throw new Error('Controllo di integrità fallito: riferimenti non validi nel database')

    return { db, previousVersion, currentVersion, preMigrationBackup }
  } catch (e) {
    db.close()
    throw e
  }
}
