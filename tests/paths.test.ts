import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveDataPaths } from '../src/main/paths'
import { tempDir } from './helpers'

let cleanup: () => void = () => {}
afterEach(() => cleanup())

describe('cartella dati', () => {
  it('usa il profilo utente per impostazione predefinita', () => {
    const p = resolveDataPaths({ env: {}, appDataDir: '/utente/AppData/Roaming' })
    expect(p.mode).toBe('profilo-utente')
    expect(p.root).toBe(join('/utente/AppData/Roaming', 'QUESITA'))
    expect(p.database).toBe(join(p.root, 'quesita.sqlite'))
  })

  it('usa QUESITA-data accanto all’exe solo se la cartella esiste', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const env = { PORTABLE_EXECUTABLE_DIR: t.dir }
    expect(resolveDataPaths({ env, appDataDir: '/x', preparePortable: false }).mode).toBe('profilo-utente')
    mkdirSync(join(t.dir, 'QUESITA-data'))
    const p = resolveDataPaths({ env, appDataDir: '/x' })
    expect(p.mode).toBe('portable-accanto-exe')
    expect(p.root).toBe(join(t.dir, 'QUESITA-data'))
    // Versione zip: stessa regola con la cartella dell'exe.
    expect(resolveDataPaths({ env: {}, appDataDir: '/x', exeDir: t.dir }).mode).toBe('portable-accanto-exe')
  })

  it('la portatile crea QUESITA-data accanto all’exe e copia i dati del profilo, senza i modelli', () => {
    const t = tempDir()
    cleanup = t.cleanup
    const exe = join(t.dir, 'chiavetta')
    const appData = join(t.dir, 'AppData')
    mkdirSync(join(appData, 'QUESITA', 'backup'), { recursive: true })
    mkdirSync(join(appData, 'QUESITA', 'modelli-ai'), { recursive: true })
    writeFileSync(join(appData, 'QUESITA', 'quesita.sqlite'), 'db')
    writeFileSync(join(appData, 'QUESITA', 'backup', 'b1.sqlite'), 'b')
    writeFileSync(join(appData, 'QUESITA', 'modelli-ai', 'm.gguf'), 'grande')
    mkdirSync(exe)
    const p = resolveDataPaths({ env: { PORTABLE_EXECUTABLE_DIR: exe }, appDataDir: appData })
    expect(p.mode).toBe('portable-accanto-exe')
    expect(p.root).toBe(join(exe, 'QUESITA-data'))
    expect(p.copiedFrom).toBe(join(appData, 'QUESITA'))
    expect(readFileSync(p.database, 'utf8')).toBe('db')
    expect(existsSync(join(p.backups, 'b1.sqlite'))).toBe(true)
    expect(existsSync(join(p.models, 'm.gguf'))).toBe(false)
    // I dati originali restano dove sono.
    expect(existsSync(join(appData, 'QUESITA', 'quesita.sqlite'))).toBe(true)
    // Ai riavvii la cartella esiste già: nessuna nuova copia.
    expect(resolveDataPaths({ env: { PORTABLE_EXECUTABLE_DIR: exe }, appDataDir: appData }).copiedFrom).toBeUndefined()
  })

  it('la variabile QUESITA_DATA_DIR ha la precedenza', () => {
    const p = resolveDataPaths({ env: { QUESITA_DATA_DIR: '/dati' }, appDataDir: '/x' })
    expect(p.mode).toBe('variabile-ambiente')
    expect(p.root).toBe('/dati')
  })
})
