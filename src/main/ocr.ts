/**
 * Riconoscimento del testo (OCR) per i PDF scansionati, tutto in locale:
 * pdf.js disegna la pagina come immagine (@napi-rs/canvas) e Tesseract (tesseract.js, WebAssembly)
 * ne legge il testo con il modello italiano incluso nell'app. Nessun servizio esterno, nessun download.
 */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const requireHere = createRequire(import.meta.url)

/** Cartella del modello italiano; nell'app impacchettata si legge dalla copia fuori dall'archivio asar. */
function italianDataDir(): string {
  const dir = join(dirname(requireHere.resolve('@tesseract.js-data/ita/package.json')), '4.0.0_best_int')
  return dir.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1')
}

/** Testo di una pagina ricavato dall'OCR, diviso in righe. */
export function ocrTextToLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

const START_TIMEOUT_MS = 60_000
const PAGE_TIMEOUT_MS = 120_000

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** Il primo fra il risultato, l'errore del worker e il tempo massimo. */
function race<T>(p: Promise<T>, failed: Promise<never>, ms: number, timeoutMessage: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms)
  })
  return Promise.race([p, failed, timeout]).finally(() => clearTimeout(timer))
}

export interface OcrProgress {
  done: number
  total: number
}

/**
 * Legge le pagine indicate (numeri da 1) e restituisce le righe di ciascuna.
 * Le pagine si elaborano una alla volta: con molte pagine ci vuole tempo (circa 2–6 secondi a pagina).
 */
export async function ocrPdfPages(
  data: Uint8Array,
  pages: number[],
  opts: { signal?: AbortSignal; onProgress?: (p: OcrProgress) => void } = {}
): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>()
  if (pages.length === 0) return out
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { createWorker, OEM } = await import('tesseract.js')
  const task = pdfjs.getDocument({ data: data.slice(), verbosity: 0, disableFontFace: true })
  const doc = await task.promise
  // Se il worker di Tesseract fallisce (file mancante, memoria) createWorker non risponde più:
  // l'errore del worker e un tempo massimo interrompono l'attesa con un messaggio chiaro.
  let workerError: ((e: Error) => void) | null = null
  const failed = new Promise<never>((_, reject) => {
    workerError = reject
  })
  failed.catch(() => {})
  const fail = (e: unknown) => workerError?.(new Error(`Il riconoscimento del testo (OCR) non è riuscito: ${errorText(e)}`))
  const worker = await race(
    createWorker('ita', OEM.LSTM_ONLY, {
      langPath: italianDataDir(),
      gzip: true,
      cacheMethod: 'none',
      errorHandler: fail
    }),
    failed,
    START_TIMEOUT_MS,
    "Il motore OCR non si è avviato entro un minuto. Riprova o importa un PDF con testo selezionabile."
  ).catch(async (e) => {
    await task.destroy().catch(() => {})
    throw e
  })
  try {
    let done = 0
    for (const n of pages) {
      if (opts.signal?.aborted) break
      const page = await doc.getPage(n)
      // Circa 300 dpi: abbastanza per il testo stampato, senza immagini enormi.
      const viewport = page.getViewport({ scale: 300 / 72 })
      const factory = doc.canvasFactory as unknown as {
        create(w: number, h: number): { canvas: { toBuffer(type: string): Buffer }; context: unknown }
        destroy(c: unknown): void
      }
      const target = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height))
      await page.render({ canvasContext: target.context as never, canvas: target.canvas as never, viewport }).promise
      const png = target.canvas.toBuffer('image/png')
      factory.destroy(target)
      page.cleanup()
      const { data: result } = await race(
        worker.recognize(png),
        failed,
        PAGE_TIMEOUT_MS,
        `L'OCR della pagina ${n} non ha risposto entro due minuti. Riprova o importa un PDF con testo selezionabile.`
      )
      out.set(n, ocrTextToLines(result.text))
      done++
      opts.onProgress?.({ done, total: pages.length })
    }
  } finally {
    await worker.terminate().catch(() => {})
    await task.destroy().catch(() => {})
  }
  return out
}
