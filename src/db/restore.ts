/**
 * Ripristino di una copia di sicurezza e cancellazione completa dei dati.
 *
 * Entrambe le operazioni sostituiscono il file del database, quindi non avvengono con il database aperto:
 * vengono programmate con un file-marcatore e applicate al riavvio, prima di aprire i dati.
 * Prima di sostituire qualunque cosa viene sempre salvata una copia dello stato attuale.
 */
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { backupTo, timestampForFile } from './database'
import { LATEST_SCHEMA_VERSION } from './migrations'
import { SAFETY_PREFIX } from './backups'

export interface BackupCheck {
  ok: boolean
  schemaVersion: number
  questions: number
  panieri: number
  /** Motivo leggibile se la copia non è utilizzabile. */
  problem: string | null
}

/** Apre la copia in sola lettura e controlla che sia un database QUESITA integro e compatibile. */
export function inspectBackup(file: string): BackupCheck {
  const fail = (problem: string): BackupCheck => ({ ok: false, schemaVersion: 0, questions: 0, panieri: 0, problem })
  if (!existsSync(file)) return fail('File non trovato.')
  let db: DatabaseSync | null = null
  try {
    db = new DatabaseSync(file, { readOnly: true })
    const integrity = db.prepare('PRAGMA integrity_check').get() as Record<string, unknown>
    if (Object.values(integrity)[0] !== 'ok') return fail('Il file è danneggiato (controllo di integrità non superato).')
    const hasTable = (name: string) => !!db!.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
    if (!hasTable('schema_migrations') || !hasTable('questions')) return fail('Il file non è un database di QUESITA.')
    const v = Number((db.prepare('SELECT MAX(version) v FROM schema_migrations').get() as { v: number | null }).v ?? 0)
    if (v > LATEST_SCHEMA_VERSION) return fail(`La copia è stata creata da una versione più recente di QUESITA (schema ${v}).`)
    const count = (t: string) => Number((db!.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n)
    return { ok: true, schemaVersion: v, questions: count('questions'), panieri: count('panieri'), problem: null }
  } catch {
    return fail('Il file non è un database SQLite leggibile.')
  } finally {
    db?.close()
  }
}

type Pending = { action: 'restore'; source: string } | { action: 'reset' }

const markerFile = (dataRoot: string) => join(dataRoot, 'operazione-in-attesa.json')

/** Programma il ripristino al prossimo avvio. La copia deve trovarsi nella cartella dei backup. */
export function scheduleRestore(dataRoot: string, backupDir: string, source: string): BackupCheck {
  const abs = resolve(source)
  if (dirname(abs) !== resolve(backupDir)) throw new Error('La copia da ripristinare deve trovarsi nella cartella dei backup.')
  const check = inspectBackup(abs)
  if (check.ok) writeFileSync(markerFile(dataRoot), JSON.stringify({ action: 'restore', source: abs } satisfies Pending))
  return check
}

/** Programma la cancellazione di tutti i dati al prossimo avvio (copie di sicurezza e log restano). */
export function scheduleReset(dataRoot: string): void {
  writeFileSync(markerFile(dataRoot), JSON.stringify({ action: 'reset' } satisfies Pending))
}

export function cancelPending(dataRoot: string): void {
  rmSync(markerFile(dataRoot), { force: true })
}

export function pendingOperation(dataRoot: string): Pending | null {
  try {
    const p = JSON.parse(readFileSync(markerFile(dataRoot), 'utf8')) as Pending
    return p.action === 'restore' || p.action === 'reset' ? p : null
  } catch {
    return null
  }
}

export interface AppliedOperation {
  action: Pending['action']
  /** Copia dello stato precedente, sempre creata prima di sostituire i dati. */
  safetyBackup: string | null
  error: string | null
}

/**
 * Da chiamare all'avvio, prima di aprire il database.
 * `extraFiles` sono altri file da eliminare in caso di cancellazione completa (es. chiavi cifrate).
 */
export function applyPendingOperation(opts: {
  dataRoot: string
  database: string
  backupDir: string
  extraPaths: string[]
}): AppliedOperation | null {
  const pending = pendingOperation(opts.dataRoot)
  if (!pending) return null
  // Il marcatore si rimuove subito: un errore non deve ripetersi a ogni avvio.
  cancelPending(opts.dataRoot)
  let safetyBackup: string | null = null
  try {
    if (pending.action === 'restore') {
      const check = inspectBackup(pending.source)
      if (!check.ok) return { action: 'restore', safetyBackup: null, error: check.problem }
    }
    if (existsSync(opts.database)) {
      mkdirSync(opts.backupDir, { recursive: true })
      safetyBackup = join(opts.backupDir, `${SAFETY_PREFIX}prima-${pending.action === 'restore' ? 'del-ripristino' : 'della-cancellazione'}-${timestampForFile()}.sqlite`)
      const current = new DatabaseSync(opts.database)
      try {
        backupTo(current, safetyBackup)
      } finally {
        current.close()
      }
    }
    for (const suffix of ['', '-wal', '-shm']) rmSync(opts.database + suffix, { force: true })
    if (pending.action === 'restore') {
      copyFileSync(pending.source, opts.database)
    } else {
      for (const p of opts.extraPaths) rmSync(p, { recursive: true, force: true })
    }
    return { action: pending.action, safetyBackup, error: null }
  } catch (e) {
    return { action: pending.action, safetyBackup, error: e instanceof Error ? e.message : String(e) }
  }
}
