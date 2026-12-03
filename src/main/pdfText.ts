/**
 * Estrazione del testo da PDF con pdf.js, in locale (nessun servizio esterno).
 * Restituisce le righe di ogni pagina; le pagine senza testo vengono segnalate
 * (probabile scansione: l'OCR non è ancora disponibile).
 */
import type { PageText } from '../core/import/textParser'

export class PdfReadError extends Error {
  constructor(
    message: string,
    readonly reason: 'password' | 'invalid' | 'too_many_pages'
  ) {
    super(message)
    this.name = 'PdfReadError'
  }
}

export interface PdfTextResult {
  pages: PageText[]
  pageCount: number
  pagesWithoutText: number[]
}

interface TextItem {
  str: string
  transform: number[]
  width: number
  height: number
  hasEOL?: boolean
  fontName?: string
}

export const MAX_PDF_PAGES = 2000

export async function extractPdfText(data: Uint8Array): Promise<PdfTextResult> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
      data,
      useSystemFonts: false,
      disableFontFace: true,
      stopAtErrors: false,
      verbosity: 0
    })
  let doc
  try {
    doc = await task.promise
  } catch (e) {
    await task.destroy().catch(() => {})
    const name = e instanceof Error ? e.name : ''
    if (name === 'PasswordException') {
      throw new PdfReadError('Il PDF è protetto da password: QUESITA non può leggerlo.', 'password')
    }
    throw new PdfReadError('Il file non è un PDF valido o è danneggiato.', 'invalid')
  }
  try {
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new PdfReadError(`Il PDF ha ${doc.numPages} pagine: il massimo è ${MAX_PDF_PAGES}.`, 'too_many_pages')
    }
    const pages: PageText[] = []
    const pagesWithoutText: number[] = []
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      const rows = itemsToRows(content.items as TextItem[])
      const lines = rows.map((r) => r.text)
      if (lines.join('').trim().length === 0) pagesWithoutText.push(n)
      pages.push({ page: n, lines, meta: rows.map((r) => ({ x: r.x, font: r.font })) })
      page.cleanup()
    }
    return { pages, pageCount: doc.numPages, pagesWithoutText }
  } finally {
    await task.destroy()
  }
}

type Part = { str: string; x: number; y: number; w: number; h: number; font: string }
/** Riga ricostruita, con il margine sinistro e il carattere del primo frammento (servono a capire la struttura). */
export type Row = { text: string; x: number; font: string }

/**
 * Ricostruisce le righe ordinando i frammenti per posizione verticale e orizzontale.
 * Le pagine a due colonne (come le banche dati dei concorsi) si leggono prima a sinistra e poi a destra;
 * titoli e intestazioni a tutta larghezza restano al loro posto.
 */
export function itemsToLines(items: TextItem[]): string[] {
  return itemsToRows(items).map((r) => r.text)
}

export function itemsToRows(items: TextItem[]): Row[] {
  const parts: Part[] = items
    .filter((i) => typeof i.str === 'string' && i.str.trim() !== '')
    // Il testo ruotato (filigrane in diagonale come "BANCA DATI", scritte verticali a margine) non fa parte delle domande.
    .filter((i) => Math.abs(i.transform[1] ?? 0) < 0.01 && Math.abs(i.transform[2] ?? 0) < 0.01)
    .map((i) => ({ str: i.str, x: i.transform[4] ?? 0, y: i.transform[5] ?? 0, w: i.width, h: Math.abs(i.height) || 10, font: i.fontName ?? '' }))
  const split = findGutter(parts)
  if (split === null) return rowsToLines(parts)
  const spanning = parts.filter((p) => crosses(p, split)).sort((a, b) => b.y - a.y)
  const rest = parts.filter((p) => !crosses(p, split))
  const out: Row[] = []
  // Fasce orizzontali separate dai titoli a tutta larghezza: in ognuna, colonna sinistra e poi destra.
  let top = Infinity
  for (const band of [...spanning.map((p) => p.y), -Infinity]) {
    // I frammenti sulla stessa riga di un titolo (es. il numero "01." prima di una domanda lunga) stanno con il titolo.
    const sameRow = (p: Part, y: number) => Number.isFinite(y) && Math.abs(p.y - y) < p.h / 2
    const inBand = rest.filter((p) => p.y < top && p.y > band && !sameRow(p, band) && !sameRow(p, top))
    out.push(...rowsToLines(inBand.filter((p) => p.x < split)), ...rowsToLines(inBand.filter((p) => p.x >= split)))
    const title = [...spanning.filter((p) => p.y === band), ...rest.filter((p) => sameRow(p, band))]
    if (title.length) out.push(...rowsToLines(title))
    top = band
  }
  return out
}

const crosses = (p: Part, s: number) => p.x < s && p.x + p.w > s

/** Cerca un corridoio verticale vuoto vicino al centro del testo; null se la pagina è a una colonna. */
export function findGutter(parts: Part[]): number | null {
  if (parts.length < 12) return null
  const minX = Math.min(...parts.map((p) => p.x))
  const maxX = Math.max(...parts.map((p) => p.x + p.w))
  const range = maxX - minX
  if (range < 200) return null
  // Per ogni posizione si contano i frammenti che la attraversano; si sceglie il centro del corridoio più largo.
  const from = Math.floor(minX + range * 0.3)
  const to = Math.ceil(minX + range * 0.7)
  const counts: number[] = []
  for (let x = from; x <= to; x++) counts.push(parts.filter((p) => crosses(p, x)).length)
  const min = Math.min(...counts)
  let bestRun = { start: 0, len: 0 }
  for (let i = 0; i < counts.length; ) {
    if (counts[i] !== min) {
      i++
      continue
    }
    let j = i
    while (j < counts.length && counts[j] === min) j++
    if (j - i > bestRun.len) bestRun = { start: i, len: j - i }
    i = j
  }
  if (bestRun.len < 2) return null
  const best = { s: from + bestRun.start + Math.floor(bestRun.len / 2), cross: min }
  if (!best || best.cross > Math.max(2, parts.length * 0.05)) return null
  const rows = (side: Part[]) => new Set(side.map((p) => Math.round(p.y))).size
  const left = parts.filter((p) => !crosses(p, best!.s) && p.x < best!.s)
  const right = parts.filter((p) => !crosses(p, best!.s) && p.x >= best!.s)
  if (rows(left) < 5 || rows(right) < 5) return null
  if (left.length < parts.length * 0.15 || right.length < parts.length * 0.15) return null
  // Le due colonne devono stare affiancate: righe a destra all'altezza del testo di sinistra e viceversa.
  // (Un'intestazione in alto a destra e domande corte a sinistra non sono due colonne.)
  const side = (a: Part[], b: Part[]) => {
    const lo = Math.min(...b.map((p) => p.y))
    const hi = Math.max(...b.map((p) => p.y))
    return new Set(a.filter((p) => p.y >= lo && p.y <= hi).map((p) => Math.round(p.y))).size
  }
  if (side(right, left) < 5 || side(left, right) < 5) return null
  return best.s
}

function rowsToLines(parts: Part[]): Row[] {
  // Raggruppa per riga con tolleranza pari a metà altezza del carattere.
  const rows: Array<{ y: number; h: number; items: typeof parts }> = []
  for (const p of parts) {
    if (!p.str.trim()) continue
    const row = rows.find((r) => Math.abs(r.y - p.y) <= Math.max(2, Math.min(r.h, p.h) * 0.5))
    if (row) row.items.push(p)
    else rows.push({ y: p.y, h: p.h, items: [p] })
  }
  rows.sort((a, b) => b.y - a.y)
  return rows.map((r) => {
    r.items.sort((a, b) => a.x - b.x)
    let line = ''
    let lastEnd: number | null = null
    for (const it of r.items) {
      const gap = lastEnd === null ? 0 : it.x - lastEnd
      if (lastEnd !== null && gap > it.h * 0.15 && !line.endsWith(' ') && !it.str.startsWith(' ')) line += ' '
      line += it.str
      lastEnd = it.x + it.w
    }
    // Il carattere della riga è quello del frammento più lungo (il numero "01." può avere un altro stile).
    const main = r.items.reduce((a, b) => (b.str.length > a.str.length ? b : a))
    return { text: line.replace(/\s+/g, ' ').trim(), x: Math.round(r.items[0]!.x * 10) / 10, font: main.font }
  })
}
