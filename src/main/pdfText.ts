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
      const lines = itemsToLines(content.items as TextItem[])
      if (lines.join('').trim().length === 0) pagesWithoutText.push(n)
      pages.push({ page: n, lines })
      page.cleanup()
    }
    return { pages, pageCount: doc.numPages, pagesWithoutText }
  } finally {
    await task.destroy()
  }
}

/** Ricostruisce le righe ordinando i frammenti per posizione verticale e orizzontale. */
export function itemsToLines(items: TextItem[]): string[] {
  const parts = items
    .filter((i) => typeof i.str === 'string')
    .map((i) => ({ str: i.str, x: i.transform[4] ?? 0, y: i.transform[5] ?? 0, w: i.width, h: Math.abs(i.height) || 10 }))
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
    return line.replace(/\s+/g, ' ').trim()
  })
}
