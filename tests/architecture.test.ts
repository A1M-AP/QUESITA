/**
 * Confini tra i livelli: tengono il dominio separato dal packaging desktop, così che una futura versione
 * SaaS possa riusarlo (vedi docs/EVOLUZIONE-SAAS.md). Il test legge gli import dei sorgenti.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, dirname, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = resolve(__dirname, '..', 'src')

interface Import {
  file: string
  spec: string
  typeOnly: boolean
  /** Per gli import relativi: livello di destinazione (core, db, main, ...). */
  layer: string | null
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return files(p)
    return /\.(ts|tsx)$/.test(n) ? [p] : []
  })
}

function importsOf(layer: string): Import[] {
  const out: Import[] = []
  for (const file of files(join(SRC, layer))) {
    const text = readFileSync(file, 'utf8')
    const re = /^\s*(import|export)\s+(type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/gm
    for (const m of text.matchAll(re)) {
      const spec = m[3] ?? m[4] ?? m[5]!
      const typeOnly = Boolean(m[2])
      let target: string | null = null
      if (spec.startsWith('.')) target = relative(SRC, resolve(dirname(file), spec)).split(sep)[0] ?? null
      out.push({ file: relative(SRC, file), spec, typeOnly, layer: target })
    }
  }
  return out
}

const fmt = (list: Import[]) => list.map((i) => `${i.file} → ${i.spec}${i.typeOnly ? ' (type)' : ''}`)

describe('confini architetturali', () => {
  it('legge davvero gli import dei sorgenti', () => {
    expect(importsOf('core').length).toBeGreaterThan(20)
    expect(importsOf('renderer').some((i) => i.layer === 'core')).toBe(true)
  })

  it('core non dipende da Electron, database, file system o interfaccia', () => {
    const allowedPackages = ['zod', 'node:crypto', '@anthropic-ai/sdk']
    const bad = importsOf('core').filter((i) =>
      i.layer !== null ? i.layer !== 'core' : !allowedPackages.includes(i.spec)
    )
    expect(fmt(bad)).toEqual([])
  })

  it('db dipende solo da core e da SQLite, non da Electron', () => {
    const bad = importsOf('db').filter((i) =>
      i.layer !== null ? !['db', 'core'].includes(i.layer) : !i.spec.startsWith('node:')
    )
    expect(fmt(bad)).toEqual([])
  })

  it('l’interfaccia non usa Electron, Node.js, database o processo principale', () => {
    const bad = importsOf('renderer').filter((i) =>
      i.layer !== null
        ? ['db', 'main', 'preload'].includes(i.layer) && !i.typeOnly
        : i.spec === 'electron' || i.spec.startsWith('node:')
    )
    expect(fmt(bad)).toEqual([])
  })

  it('il contratto condiviso contiene solo tipi verso db e main', () => {
    const bad = importsOf('shared').filter((i) => i.layer !== null && ['db', 'main'].includes(i.layer) && !i.typeOnly)
    expect(fmt(bad)).toEqual([])
  })
})
