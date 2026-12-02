import { readdirSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { backupTo, timestampForFile, type Db } from './database'

const AUTO_PREFIX = 'automatica-'
const MANUAL_PREFIX = 'manuale-'

export interface BackupInfo {
  file: string
  name: string
  sizeBytes: number
  createdAt: string
  kind: 'automatica' | 'manuale' | 'migrazione' | 'sicurezza' | 'importata'
}

/** Copie create automaticamente prima di un ripristino o di una cancellazione dei dati. */
export const SAFETY_PREFIX = 'sicurezza-'
export const IMPORTED_PREFIX = 'importata-'

export function listBackups(dir: string): BackupInfo[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => n.endsWith('.sqlite'))
    .map((name) => {
      const file = join(dir, name)
      const st = statSync(file)
      const kind: BackupInfo['kind'] = name.startsWith(AUTO_PREFIX)
        ? 'automatica'
        : name.startsWith(MANUAL_PREFIX)
          ? 'manuale'
          : name.startsWith(SAFETY_PREFIX)
            ? 'sicurezza'
            : name.startsWith(IMPORTED_PREFIX)
              ? 'importata'
              : 'migrazione'
      return { file, name, sizeBytes: st.size, createdAt: st.mtime.toISOString(), kind }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function createBackup(db: Db, dir: string, kind: 'automatica' | 'manuale'): BackupInfo {
  const prefix = kind === 'automatica' ? AUTO_PREFIX : MANUAL_PREFIX
  let file = join(dir, `${prefix}${timestampForFile()}.sqlite`)
  for (let i = 2; listBackups(dir).some((b) => b.file === file); i++) {
    file = join(dir, `${prefix}${timestampForFile()}-${i}.sqlite`)
  }
  backupTo(db, file)
  return listBackups(dir).find((b) => b.file === file)!
}

/** Elimina solo le copie automatiche più vecchie; manuali e pre-migrazione restano. */
export function pruneAutomaticBackups(dir: string, keep: number): number {
  const autos = listBackups(dir).filter((b) => b.kind === 'automatica')
  const toDelete = autos.slice(keep)
  for (const b of toDelete) rmSync(b.file, { force: true })
  return toDelete.length
}

/** Crea una copia automatica se l'ultima ha più di `maxAgeHours` ore (o non esiste). */
export function autoBackupIfDue(db: Db, dir: string, keep: number, maxAgeHours = 24, now = new Date()): BackupInfo | null {
  const last = listBackups(dir).find((b) => b.kind === 'automatica')
  if (last && now.getTime() - Date.parse(last.createdAt) < maxAgeHours * 3_600_000) return null
  const created = createBackup(db, dir, 'automatica')
  pruneAutomaticBackups(dir, keep)
  return created
}
