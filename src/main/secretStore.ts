/**
 * Archivio delle chiavi API con la cifratura del sistema operativo (Electron safeStorage:
 * DPAPI su Windows, Portachiavi su macOS, libsecret su Linux).
 * Le chiavi restano nel processo principale: l'interfaccia vede solo se esistono e gli ultimi caratteri.
 * Se la cifratura sicura non è disponibile, il salvataggio viene rifiutato (nessuna chiave in chiaro).
 */
import { safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { SecretStore } from '../core/ai/cloudVerifier'
import { UserFacingError } from '../core/errors'

interface Entry {
  enc: string
  hint: string
}

export function createSecretStore(file: string, opts: { allowWeakBackend: boolean }): SecretStore {
  const read = (): Record<string, Entry> => {
    if (!existsSync(file)) return {}
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as unknown
      return data && typeof data === 'object' ? (data as Record<string, Entry>) : {}
    } catch {
      return {}
    }
  }
  const write = (data: Record<string, Entry>) => {
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 })
    renameSync(tmp, file)
  }

  const status = (): { available: boolean; reason?: string } => {
    // Solo in sviluppo su Linux senza portachiavi (test automatici): cifratura debole ammessa esplicitamente.
    if (process.platform === 'linux' && opts.allowWeakBackend && !safeStorage.isEncryptionAvailable()) {
      safeStorage.setUsePlainTextEncryption(true)
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return { available: false, reason: 'La cifratura del sistema operativo non è disponibile su questo computer.' }
    }
    if (process.platform === 'linux' && !opts.allowWeakBackend) {
      const backend = safeStorage.getSelectedStorageBackend()
      if (backend === 'basic_text' || backend === 'unknown') {
        return { available: false, reason: 'Nessun portachiavi di sistema disponibile: le chiavi non verrebbero protette.' }
      }
    }
    return { available: true }
  }

  const decrypt = (e: Entry | undefined): string | null => {
    if (!e) return null
    try {
      return safeStorage.decryptString(Buffer.from(e.enc, 'base64'))
    } catch {
      // Es. cartella dati copiata da un altro computer o utente: la chiave va inserita di nuovo.
      return null
    }
  }

  return {
    status,
    has: (id) => decrypt(read()[id]) !== null,
    hint: (id) => read()[id]?.hint ?? null,
    get: (id) => decrypt(read()[id]),
    set(id, value) {
      const st = status()
      if (!st.available) throw new UserFacingError(`Chiave non salvata. ${st.reason ?? ''}`.trim(), 'conflict')
      const data = read()
      data[id] = { enc: safeStorage.encryptString(value).toString('base64'), hint: value.length > 8 ? value.slice(-4) : '' }
      write(data)
    },
    delete(id) {
      const data = read()
      if (!(id in data)) return
      delete data[id]
      write(data)
    }
  }
}
