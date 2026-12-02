import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync } from 'node:fs'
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
    expect(resolveDataPaths({ env, appDataDir: '/x' }).mode).toBe('profilo-utente')
    mkdirSync(join(t.dir, 'QUESITA-data'))
    const p = resolveDataPaths({ env, appDataDir: '/x' })
    expect(p.mode).toBe('portable-accanto-exe')
    expect(p.root).toBe(join(t.dir, 'QUESITA-data'))
    // Versione zip: stessa regola con la cartella dell'exe.
    expect(resolveDataPaths({ env: {}, appDataDir: '/x', exeDir: t.dir }).mode).toBe('portable-accanto-exe')
  })

  it('la variabile QUESITA_DATA_DIR ha la precedenza', () => {
    const p = resolveDataPaths({ env: { QUESITA_DATA_DIR: '/dati' }, appDataDir: '/x' })
    expect(p.mode).toBe('variabile-ambiente')
    expect(p.root).toBe('/dati')
  })
})
