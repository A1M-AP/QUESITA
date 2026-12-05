import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CATALOG_FILE, defaultCatalog, parseCatalog } from '../src/core/ai/modelCatalog'
import { createBuiltinAi } from '../src/main/builtinAi'

const log = { info: () => undefined, error: () => undefined }

describe('catalogo dei modelli', () => {
  it('il file iniziale contiene i modelli consigliati e le voci aggiunte a mano vengono controllate', () => {
    const base = parseCatalog(defaultCatalog())
    expect(base.problems).toEqual([])
    expect(base.models.map((m) => m.id)).toEqual(['qwen3-8b', 'qwen3-4b'])
    const custom = JSON.stringify({
      modelli: [
        { name: 'Mio modello', file: 'mio-modello.Q4.gguf', url: 'https://example.org/mio-modello.Q4.gguf' },
        { name: 'Senza https', file: 'x.gguf', url: 'http://example.org/x.gguf' },
        { name: 'Percorso strano', file: '../../evil.gguf', url: 'https://example.org/e.gguf' },
        { name: 'Doppione', file: 'Qwen3-4B-Q4_K_M.gguf', url: 'https://example.org/q.gguf' }
      ]
    })
    const r = parseCatalog(custom)
    expect(r.models.map((m) => m.id)).toEqual(['qwen3-8b', 'qwen3-4b', 'custom:mio-modello.Q4.gguf'])
    expect(r.models[2]).toMatchObject({ bytes: 0, custom: true, license: 'non indicata' })
    expect(r.problems).toHaveLength(2)
    expect(r.problems[0]).toMatch(/Voce 2.*https/)
    expect(parseCatalog('{ non json').problems[0]).toMatch(/JSON/)
    expect(parseCatalog('{}').problems[0]).toMatch(/modelli/)
    expect(parseCatalog(null).models).toHaveLength(2)
  })

  it('lo stato crea il catalogo nella cartella dei modelli e i modelli della cartella precedente si copiano', async () => {
    const root = mkdtempSync(join(tmpdir(), 'quesita-v018-'))
    const dir = join(root, 'nuova', 'modelli-ai')
    const previousDir = join(root, 'vecchia', 'modelli-ai')
    mkdirSync(previousDir, { recursive: true })
    const gguf = Buffer.concat([Buffer.from('GGUF'), Buffer.alloc(2048)])
    writeFileSync(join(previousDir, 'piccolo.gguf'), gguf)
    const ai = createBuiltinAi({ dir, previousDir, selected: () => null, gpu: () => 'cpu', log, fetch: fetch })
    const st = await ai.status()
    expect(st.dir).toBe(dir)
    expect(existsSync(join(dir, CATALOG_FILE))).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, CATALOG_FILE), 'utf8')).modelli).toHaveLength(2)
    expect(st.catalog).toEqual({ path: join(dir, CATALOG_FILE), problems: [] })
    expect(st.previous).toEqual({ dir: previousDir, files: [{ file: 'piccolo.gguf', bytes: gguf.length }] })
    expect(st.models).toEqual([])
    expect(await ai.copyPrevious()).toBe(1)
    const after = await ai.status()
    expect(after.models).toEqual([{ file: 'piccolo.gguf', bytes: gguf.length }])
    expect(after.previous).toBeNull()
    expect(existsSync(join(previousDir, 'piccolo.gguf'))).toBe(true)
    // Un modello copiato a mano nella cartella compare nell'elenco.
    writeFileSync(join(dir, 'a-mano.gguf'), gguf)
    expect((await ai.status()).models.map((m) => m.file)).toEqual(['a-mano.gguf', 'piccolo.gguf'])
    // Voce aggiunta a mano al catalogo: compare tra i modelli da scaricare.
    writeFileSync(
      join(dir, CATALOG_FILE),
      JSON.stringify({ modelli: [{ name: 'Extra', file: 'extra.gguf', url: 'https://example.org/extra.gguf' }] })
    )
    expect((await ai.status()).recommended.map((m) => m.file)).toContain('extra.gguf')
  })
})

describe('aggiunta al catalogo dal modulo', () => {
  it('aggiunge una voce valida, rifiuta doppioni e indirizzi non https', async () => {
    const { addCatalogEntry } = await import('../src/core/ai/modelCatalog')
    const next = addCatalogEntry(defaultCatalog(), { name: 'Extra', file: 'extra.gguf', url: 'https://example.org/extra.gguf', note: '' })
    expect(parseCatalog(next).models.map((m) => m.file)).toContain('extra.gguf')
    expect(JSON.parse(next).istruzioni).toBeTruthy()
    expect(() => addCatalogEntry(next, { name: 'Extra', file: 'extra.gguf', url: 'https://example.org/x.gguf' })).toThrow(/già/)
    expect(() => addCatalogEntry(next, { name: 'X', file: 'x.gguf', url: 'http://example.org/x.gguf' })).toThrow(/https/)
    expect(() => addCatalogEntry('{rotto', { name: 'X', file: 'x.gguf', url: 'https://example.org/x.gguf' })).toThrow(/JSON/)
  })
})
