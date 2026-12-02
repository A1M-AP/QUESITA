import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDatabase } from '../src/db/database'
import { createBackup, listBackups } from '../src/db/backups'
import { applyPendingOperation, inspectBackup, pendingOperation, scheduleReset, scheduleRestore } from '../src/db/restore'
import { openService, seed, tempDir } from './helpers'

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function dataDir() {
  const t = tempDir()
  cleanups.push(t.cleanup)
  return { root: t.dir, database: join(t.dir, 'quesita.sqlite'), backups: join(t.dir, 'backup') }
}

describe('ripristino e cancellazione dei dati', () => {
  it('controlla le copie prima di usarle', () => {
    const d = dataDir()
    const { db, service } = openService(d.database)
    seed(service)
    const b = createBackup(db, d.backups, 'manuale')
    db.close()
    expect(inspectBackup(b.file)).toMatchObject({ ok: true, panieri: 1, questions: 0 })
    const junk = join(d.backups, 'rotto.sqlite')
    writeFileSync(junk, 'non è un database')
    expect(inspectBackup(junk).ok).toBe(false)
    const other = join(d.backups, 'altro.sqlite')
    const o = new DatabaseSync(other)
    o.exec('CREATE TABLE x (a)')
    o.close()
    expect(inspectBackup(other).problem).toMatch(/non è un database di QUESITA/)
    expect(() => scheduleRestore(d.root, d.backups, join(d.root, 'fuori.sqlite'))).toThrow()
  })

  it('ripristina al riavvio salvando prima lo stato attuale', () => {
    const d = dataDir()
    const first = openService(d.database)
    seed(first.service)
    const b = createBackup(first.db, d.backups, 'manuale')
    first.service.createCourse({ name: 'Corso aggiunto dopo la copia' })
    first.db.close()

    expect(scheduleRestore(d.root, d.backups, b.file).ok).toBe(true)
    expect(pendingOperation(d.root)).toMatchObject({ action: 'restore' })
    const applied = applyPendingOperation({ dataRoot: d.root, database: d.database, backupDir: d.backups, extraPaths: [] })
    expect(applied).toMatchObject({ action: 'restore', error: null })
    expect(applied!.safetyBackup && existsSync(applied!.safetyBackup)).toBeTruthy()
    expect(listBackups(d.backups).some((x) => x.kind === 'sicurezza')).toBe(true)
    expect(pendingOperation(d.root)).toBeNull()

    const reopened = openService(d.database)
    expect(reopened.service.listCourses().map((c) => c.name)).toEqual(['Giurisprudenza'])
    reopened.db.close()
    // Nessuna operazione in attesa: non succede nulla.
    expect(applyPendingOperation({ dataRoot: d.root, database: d.database, backupDir: d.backups, extraPaths: [] })).toBeNull()
  })

  it('la cancellazione completa elimina dati e chiavi ma lascia le copie', () => {
    const d = dataDir()
    const { db, service } = openService(d.database)
    seed(service)
    db.close()
    const secrets = join(d.root, 'credenziali.json')
    writeFileSync(secrets, '{}')
    mkdirSync(join(d.root, 'archivio'))
    scheduleReset(d.root)
    const applied = applyPendingOperation({ dataRoot: d.root, database: d.database, backupDir: d.backups, extraPaths: [secrets, join(d.root, 'archivio')] })
    expect(applied?.error).toBeNull()
    expect(existsSync(d.database)).toBe(false)
    expect(existsSync(secrets)).toBe(false)
    expect(existsSync(applied!.safetyBackup!)).toBe(true)
    const fresh = openDatabase(d.database)
    expect((fresh.db.prepare('SELECT COUNT(*) n FROM courses').get() as { n: number }).n).toBe(0)
    fresh.db.close()
  })
})
