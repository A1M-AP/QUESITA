import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getSchemaVersion, openDatabase, SchemaTooNewError } from '../src/db/database'
import { LATEST_SCHEMA_VERSION, MIGRATIONS } from '../src/db/migrations'
import { autoBackupIfDue, createBackup, listBackups, pruneAutomaticBackups } from '../src/db/backups'
import { SettingsStore } from '../src/db/settingsStore'
import { DEFAULT_SETTINGS } from '../src/core/settings'
import { openService, seed, tempDir } from './helpers'

let cleanup: () => void = () => {}
afterEach(() => cleanup())

describe('migrazioni', () => {
  it('crea lo schema su un database nuovo e registra la versione', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const r = openDatabase(join(t.dir, 'q.sqlite'))
    expect(r.previousVersion).toBe(0)
    expect(r.currentVersion).toBe(LATEST_SCHEMA_VERSION)
    expect(r.preMigrationBackup).toBeNull()
    const tables = (r.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(
      (x) => x.name
    )
    expect(tables).toEqual(
      expect.arrayContaining(['courses', 'subjects', 'exams', 'panieri', 'questions', 'question_options', 'app_settings'])
    )
    r.db.close()
  })

  it('è idempotente: riaprire non riapplica le migrazioni', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const file = join(t.dir, 'q.sqlite')
    openDatabase(file).db.close()
    const again = openDatabase(file)
    expect(again.previousVersion).toBe(LATEST_SCHEMA_VERSION)
    expect(again.currentVersion).toBe(LATEST_SCHEMA_VERSION)
    expect((again.db.prepare('SELECT COUNT(*) n FROM schema_migrations').get() as { n: number }).n).toBe(
      MIGRATIONS.length
    )
    again.db.close()
  })

  it('salva una copia prima di migrare un database esistente e conserva i dati', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const file = join(t.dir, 'q.sqlite')
    const { service, db } = openService(file)
    seed(service)
    db.close()

    // Simula il rilascio di una nuova versione con una migrazione in più.
    const future = [
      ...MIGRATIONS,
      { version: LATEST_SCHEMA_VERSION + 1, name: 'test', sql: 'ALTER TABLE courses ADD COLUMN color TEXT' }
    ]
    const r = openDatabase(file, { migrations: future })
    expect(r.previousVersion).toBe(LATEST_SCHEMA_VERSION)
    expect(r.currentVersion).toBe(LATEST_SCHEMA_VERSION + 1)
    expect(r.preMigrationBackup).not.toBeNull()
    expect(existsSync(r.preMigrationBackup!)).toBe(true)
    expect((r.db.prepare('SELECT COUNT(*) n FROM courses').get() as { n: number }).n).toBe(1)
    r.db.close()

    const copy = new DatabaseSync(r.preMigrationBackup!)
    expect(getSchemaVersion(copy)).toBe(LATEST_SCHEMA_VERSION)
    expect((copy.prepare('SELECT COUNT(*) n FROM questions').get() as { n: number }).n).toBe(0)
    expect((copy.prepare('SELECT COUNT(*) n FROM panieri').get() as { n: number }).n).toBe(1)
    copy.close()
  })

  it('annulla una migrazione fallita senza perdere dati', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const file = join(t.dir, 'q.sqlite')
    const { service, db } = openService(file)
    seed(service)
    db.close()

    const broken = [
      ...MIGRATIONS,
      {
        version: LATEST_SCHEMA_VERSION + 1,
        name: 'rotta',
        sql: 'ALTER TABLE courses ADD COLUMN x TEXT; SELECT * FROM tabella_inesistente;'
      }
    ]
    expect(() => openDatabase(file, { migrations: broken })).toThrow()

    const check = new DatabaseSync(file)
    expect(getSchemaVersion(check)).toBe(LATEST_SCHEMA_VERSION)
    expect((check.prepare('SELECT COUNT(*) n FROM courses').get() as { n: number }).n).toBe(1)
    const cols = (check.prepare('PRAGMA table_info(courses)').all() as Array<{ name: string }>).map((c) => c.name)
    expect(cols).not.toContain('x')
    check.close()
  })

  it('rifiuta un database creato da una versione più recente senza modificarlo', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const file = join(t.dir, 'q.sqlite')
    openDatabase(file).db.close()
    const raw = new DatabaseSync(file)
    raw.prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (999, 'futuro', 'x')").run()
    raw.close()
    expect(() => openDatabase(file)).toThrow(SchemaTooNewError)
  })
})

describe('copie di sicurezza', () => {
  it('crea, elenca e sfoltisce solo le copie automatiche', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const { db, service } = openService(join(t.dir, 'q.sqlite'))
    seed(service)
    const dir = join(t.dir, 'backup')
    const manual = createBackup(db, dir, 'manuale')
    expect(existsSync(manual.file)).toBe(true)
    for (let i = 0; i < 4; i++) createBackup(db, dir, 'automatica')
    expect(listBackups(dir).filter((b) => b.kind === 'automatica')).toHaveLength(4)
    expect(pruneAutomaticBackups(dir, 2)).toBe(2)
    expect(listBackups(dir).filter((b) => b.kind === 'automatica')).toHaveLength(2)
    expect(listBackups(dir).filter((b) => b.kind === 'manuale')).toHaveLength(1)

    // La copia contiene davvero i dati.
    const copy = new DatabaseSync(manual.file)
    expect((copy.prepare('SELECT COUNT(*) n FROM panieri').get() as { n: number }).n).toBe(1)
    copy.close()
    db.close()
  })

  it('crea la copia automatica solo se l’ultima è più vecchia di 24 ore', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const { db } = openService(join(t.dir, 'q.sqlite'))
    const dir = join(t.dir, 'backup')
    expect(autoBackupIfDue(db, dir, 5)).not.toBeNull()
    expect(autoBackupIfDue(db, dir, 5)).toBeNull()
    expect(autoBackupIfDue(db, dir, 5, 24, new Date(Date.now() + 25 * 3_600_000))).not.toBeNull()
    db.close()
  })
})

describe('impostazioni', () => {
  it('usa i predefiniti, salva le modifiche e ignora valori corrotti', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const { db } = openService(join(t.dir, 'q.sqlite'))
    const store = new SettingsStore(db)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.aiMode).toBe('combined')
    expect(store.update({ theme: 'dark' }).theme).toBe('dark')
    expect(() => store.update({ theme: 'viola' })).toThrow()
    db.prepare("UPDATE app_settings SET value = '{rotto' WHERE key = 'keepBackups'").run()
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark' })
    db.close()
  })
})
