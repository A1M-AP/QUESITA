/**
 * Lettura dei file da importare (nel processo principale, solo in locale).
 */
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { UserFacingError } from '../core/errors'
import { analyzeCsv, csvToCandidates } from '../core/import/csv'
import { parseDocumentText } from '../core/import/textParser'
import type { CsvState, DocumentReport, ImportCandidate, ImportFileKind } from '../core/import/types'
import { extractPdfText, PdfReadError } from './pdfText'
import { ocrPdfPages } from './ocr'

/** Pagine lette al massimo con l'OCR in una importazione (circa 2–6 secondi a pagina). */
export const MAX_OCR_PAGES = 300

export const MAX_SIZE: Record<ImportFileKind, number> = {
  csv: 10 * 1024 * 1024,
  pdf: 50 * 1024 * 1024
}

export interface ReadFileResult {
  fileName: string
  fileKind: ImportFileKind
  fileSha256: string
  fileSize: number
  data: Uint8Array
  candidates: ImportCandidate[]
  report: DocumentReport
  csv: CsvState | null
}

/** Decodifica testo: UTF-8 se valido, altrimenti Windows-1252 (tipico dei CSV salvati da Excel). */
export function decodeText(data: Uint8Array): { text: string; encoding: string } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(data), encoding: 'UTF-8' }
  } catch {
    return { text: new TextDecoder('windows-1252').decode(data), encoding: 'Windows-1252' }
  }
}

export async function readImportFile(path: string): Promise<ReadFileResult> {
  const ext = extname(path).toLowerCase()
  const fileKind: ImportFileKind | null = ext === '.csv' || ext === '.txt' ? 'csv' : ext === '.pdf' ? 'pdf' : null
  if (!fileKind) throw new UserFacingError('Formato non supportato: scegli un file .csv o .pdf.', 'validation')

  const info = await stat(path)
  if (info.size === 0) throw new UserFacingError('Il file è vuoto.', 'validation')
  if (info.size > MAX_SIZE[fileKind]) {
    throw new UserFacingError(
      `Il file è troppo grande (${(info.size / 1024 / 1024).toFixed(1)} MB). Il limite per i ${fileKind.toUpperCase()} è ${MAX_SIZE[fileKind] / 1024 / 1024} MB.`,
      'validation'
    )
  }
  const data = new Uint8Array(await readFile(path))
  const fileSha256 = createHash('sha256').update(data).digest('hex')
  const base = { fileName: basename(path), fileKind, fileSha256, fileSize: data.length, data }

  // Un file di testo può essere una tabella (CSV) o un documento con domande numerate, come una banca dati.
  if (ext === '.txt') {
    const { text } = decodeText(data)
    if (!text.includes('\u0000')) {
      const doc = parseDocumentText([{ page: 1, lines: text.replace(/\r\n?/g, '\n').split('\n') }])
      if (doc.candidates.length >= 3) {
        return {
          ...base,
          fileKind: 'pdf',
          candidates: doc.candidates,
          csv: null,
          report: { pageCount: 0, pagesWithoutText: [], notes: doc.notes, answerRule: doc.answerRule, sections: doc.sections }
        }
      }
    }
  }

  if (fileKind === 'csv') {
    const { text, encoding } = decodeText(data)
    if (text.includes('\u0000')) throw new UserFacingError('Il file non sembra un CSV di testo.', 'validation')
    const csv = analyzeCsv(text)
    const candidates = csvToCandidates(csv)
    const notes = [`Codifica del testo: ${encoding}. Separatore: ${csv.delimiter === '\t' ? 'tabulazione' : `"${csv.delimiter}"`}.`]
    if (!csv.hasHeader) notes.push('Nessuna intestazione riconosciuta: controlla la mappatura delle colonne.')
    if (csv.rows.length === 0) throw new UserFacingError('Il CSV non contiene righe di dati.', 'validation')
    return { ...base, candidates, csv, report: { pageCount: 0, pagesWithoutText: [], notes } }
  }

  let pdf
  try {
    // Copia: pdf.js trasferisce il buffer che riceve, e l'OCR può doverlo rileggere.
    pdf = await extractPdfText(data.slice())
  } catch (e) {
    if (e instanceof PdfReadError) throw new UserFacingError(e.message, 'validation')
    throw e
  }
  // Pagine senza testo (scansioni): si leggono con il riconoscimento del testo, sul computer.
  const scanned = pdf.pagesWithoutText.slice(0, MAX_OCR_PAGES)
  let ocrPages = new Set<number>()
  let ocrFailed = false
  if (scanned.length > 0) {
    try {
      const read = await ocrPdfPages(data, scanned)
      ocrPages = new Set([...read].filter(([, lines]) => lines.length > 0).map(([n]) => n))
      pdf = { ...pdf, pages: pdf.pages.map((p) => (read.has(p.page) ? { page: p.page, lines: read.get(p.page)! } : p)) }
    } catch {
      ocrFailed = true
    }
  }
  const doc = parseDocumentText(pdf.pages)
  const notes = [...doc.notes]
  const unread = pdf.pagesWithoutText.filter((n) => !ocrPages.has(n))
  if (ocrPages.size === 0 && unread.length === pdf.pageCount) {
    throw new UserFacingError(
      ocrFailed
        ? 'Il PDF non contiene testo selezionabile (probabilmente è una scansione) e il riconoscimento del testo non è riuscito.'
        : 'Il PDF non contiene testo selezionabile e il riconoscimento del testo (OCR) non ha trovato scritte leggibili.',
      'validation'
    )
  }
  if (ocrPages.size > 0) {
    notes.unshift(
      `${ocrPages.size === 1 ? '1 pagina è stata letta' : `${ocrPages.size} pagine sono state lette`} con il riconoscimento del testo dalle immagini (OCR): può contenere errori di lettura, controlla testo e risposte.`
    )
    for (const c of doc.candidates) {
      if (c.source.page && ocrPages.has(c.source.page)) c.confidence = Math.min(c.confidence, 0.6)
    }
  }
  if (unread.length > 0) {
    notes.unshift(
      `Pagine senza testo selezionabile non lette${pdf.pagesWithoutText.length > MAX_OCR_PAGES ? ` (l'OCR legge al massimo ${MAX_OCR_PAGES} pagine per volta)` : ''}: ${unread.join(', ')}.`
    )
  }
  if (doc.candidates.length === 0) {
    throw new UserFacingError(
      'Nel PDF non sono state riconosciute domande numerate (es. "1." o "1)"). Controlla il formato del documento oppure usa un CSV.',
      'validation'
    )
  }
  return {
    ...base,
    candidates: doc.candidates,
    csv: null,
    report: { pageCount: pdf.pageCount, pagesWithoutText: unread, notes, answerRule: doc.answerRule, sections: doc.sections }
  }
}

export interface SolutionsFileResult {
  fileName: string
  fileSha256: string
  candidates: ImportCandidate[]
}

/** Legge un file delle soluzioni (PDF o testo) con lo stesso riconoscimento del paniere. */
export async function readSolutionsFile(path: string): Promise<SolutionsFileResult> {
  const ext = extname(path).toLowerCase()
  if (ext !== '.pdf' && ext !== '.txt') {
    throw new UserFacingError('Per le soluzioni scegli un file .pdf o .txt.', 'validation')
  }
  const info = await stat(path)
  if (info.size === 0) throw new UserFacingError('Il file è vuoto.', 'validation')
  if (info.size > MAX_SIZE.pdf) {
    throw new UserFacingError(`Il file è troppo grande (limite ${MAX_SIZE.pdf / 1024 / 1024} MB).`, 'validation')
  }
  const data = new Uint8Array(await readFile(path))
  const fileSha256 = createHash('sha256').update(data).digest('hex')
  let pages
  if (ext === '.txt') {
    const { text } = decodeText(data)
    if (text.includes('\u0000')) throw new UserFacingError('Il file non sembra un file di testo.', 'validation')
    pages = [{ page: 1, lines: text.replace(/\r\n?/g, '\n').split('\n') }]
  } else {
    try {
      pages = (await extractPdfText(data)).pages
    } catch (e) {
      if (e instanceof PdfReadError) throw new UserFacingError(e.message, 'validation')
      throw e
    }
  }
  const doc = parseDocumentText(pages)
  // Un file .txt passato come solo testo non ha pagine: il riferimento resta alla domanda.
  const candidates = ext === '.txt' ? doc.candidates.map((c) => ({ ...c, source: { ...c.source, page: undefined } })) : doc.candidates
  return { fileName: basename(path), fileSha256, candidates }
}
