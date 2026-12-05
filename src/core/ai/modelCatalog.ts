/**
 * Catalogo dei modelli dell'AI integrata: un file JSON nella cartella dei modelli ("catalogo-modelli.json") che
 * l'utente può aprire e modificare a mano per aggiungere modelli da scaricare (formato GGUF, indirizzo https).
 *
 * Il contenuto del file è un dato scritto a mano: ogni voce è controllata, quelle non valide vengono ignorate
 * e segnalate, mai eseguite. I modelli consigliati di QUESITA restano sempre disponibili.
 */
import { z } from 'zod'
import { RECOMMENDED_MODELS, type CatalogModel } from './builtinModels'

export const CATALOG_FILE = 'catalogo-modelli.json'

export const catalogEntry = z.object({
  name: z.string().trim().min(1).max(80),
  file: z
    .string()
    .trim()
    .max(180)
    .regex(/^[\w.\-]+\.gguf$/i, 'il nome del file deve finire con .gguf e contenere solo lettere, numeri, punti, trattini'),
  url: z
    .string()
    .trim()
    .max(2000)
    .url()
    .refine((u) => new URL(u).protocol === 'https:', 'l’indirizzo deve iniziare con https://'),
  bytes: z
    .number()
    .int()
    .positive()
    .max(40 * 1024 ** 3)
    .optional(),
  note: z.string().max(300).optional(),
  license: z.string().max(60).optional()
})

/** Contenuto iniziale del file: istruzioni e i modelli consigliati come esempio. */
export function defaultCatalog(): string {
  return `${JSON.stringify(
    {
      istruzioni: [
        'Elenco dei modelli che QUESITA propone di scaricare in Impostazioni > AI > AI integrata.',
        'Per aggiungerne uno copia una voce di "modelli", cambia i valori e salva il file; poi premi "Aggiorna l’elenco" in QUESITA.',
        'Campi: name (nome mostrato), file (nome del file .gguf), url (indirizzo https del file), bytes (dimensione esatta, facoltativa), note e license (facoltativi).',
        'Puoi anche copiare direttamente un file .gguf in questa cartella: comparirà tra i modelli installati.'
      ],
      modelli: RECOMMENDED_MODELS.map((m) => ({ name: m.name, file: m.file, url: m.url, bytes: m.bytes, note: m.note, license: m.license }))
    },
    null,
    2
  )}\n`
}

/** Legge il catalogo: modelli consigliati più le voci valide del file, senza doppioni (stesso file). */
export function parseCatalog(text: string | null): { models: CatalogModel[]; problems: string[] } {
  const builtin: CatalogModel[] = RECOMMENDED_MODELS.map((m) => ({ ...m, custom: false }))
  if (text === null) return { models: builtin, problems: [] }
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^﻿/, ''))
  } catch (e) {
    return { models: builtin, problems: [`Il file non è un JSON valido (${e instanceof Error ? e.message.slice(0, 120) : 'errore'}).`] }
  }
  const list = Array.isArray(data) ? data : data && typeof data === 'object' ? (data as { modelli?: unknown }).modelli : undefined
  if (!Array.isArray(list)) return { models: builtin, problems: ['Nel file manca l’elenco "modelli".'] }
  const problems: string[] = []
  const models = [...builtin]
  list.slice(0, 100).forEach((raw, i) => {
    const r = catalogEntry.safeParse(raw)
    if (!r.success) {
      problems.push(`Voce ${i + 1}: ${r.error.issues.map((x) => `${x.path.join('.') || 'voce'}: ${x.message}`).join('; ')}`.slice(0, 300))
      return
    }
    const v = r.data
    if (models.some((m) => m.file.toLowerCase() === v.file.toLowerCase())) return
    models.push({
      id: `custom:${v.file}`,
      name: v.name,
      file: v.file,
      url: v.url,
      bytes: v.bytes ?? 0,
      note: v.note ?? 'Aggiunto da te nel catalogo dei modelli.',
      license: v.license ?? 'non indicata',
      custom: true
    })
  })
  return { models, problems }
}

/** Aggiunge una voce al testo del catalogo; errore leggibile se la voce non è valida o il file è rovinato. */
export function addCatalogEntry(text: string | null, raw: unknown): string {
  const r = catalogEntry.safeParse(raw)
  if (!r.success) throw new Error(r.error.issues.map((x) => `${x.path.join('.') || 'voce'}: ${x.message}`).join('; '))
  let data: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse((text ?? defaultCatalog()).replace(/^\uFEFF/, ''))
    data = Array.isArray(parsed) ? { modelli: parsed } : (parsed as Record<string, unknown>)
    if (!data || typeof data !== 'object' || !Array.isArray(data.modelli)) throw new Error()
  } catch {
    throw new Error('il file del catalogo non è un JSON valido: correggilo o cancellalo (verrà ricreato)')
  }
  const list = data.modelli as Array<{ file?: unknown }>
  if (parseCatalog(text).models.some((m) => m.file.toLowerCase() === r.data.file.toLowerCase()))
    throw new Error('c’è già un modello con questo nome di file')
  list.push(Object.fromEntries(Object.entries(r.data).filter(([, v]) => v !== undefined && v !== '')))
  return `${JSON.stringify(data, null, 2)}\n`
}
