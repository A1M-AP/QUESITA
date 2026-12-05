/**
 * AI integrata: un modello linguistico (file .gguf) eseguito dentro QUESITA con llama.cpp (node-llama-cpp),
 * senza programmi esterni né Internet. Usa la scheda video se disponibile (Vulkan), altrimenti il processore.
 *
 * - I modelli stanno nella cartella dati (modelli-ai); si aggiungono scegliendo un file .gguf
 *   oppure scaricando uno dei modelli consigliati (indirizzi fissi, verificati).
 * - Il modello si carica alla prima richiesta e resta in memoria; si scarica cambiando modello o chiudendo l'app.
 * - Nei log non finiscono mai prompt o risposte.
 */
import { createReadStream, createWriteStream } from 'node:fs'
import { copyFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ChatFn } from '../core/ai/adapters'
import { AiCallError } from '../core/ai/adapters'
import { UserFacingError } from '../core/errors'
import { type BuiltinModelFile, type BuiltinStatus, type CatalogModel } from '../core/ai/builtinModels'
import { addCatalogEntry, CATALOG_FILE, defaultCatalog, parseCatalog } from '../core/ai/modelCatalog'

export { RECOMMENDED_MODELS, type BuiltinModelFile, type BuiltinStatus } from '../core/ai/builtinModels'

type Nlc = typeof import('node-llama-cpp')
type Llama = Awaited<ReturnType<Nlc['getLlama']>>
type Model = Awaited<ReturnType<Llama['loadModel']>>

const MAX_MODEL_BYTES = 40 * 1024 ** 3

async function isGguf(path: string): Promise<boolean> {
  const fh = await open(path, 'r')
  try {
    const buf = Buffer.alloc(4)
    await fh.read(buf, 0, 4, 0)
    return buf.toString('latin1') === 'GGUF'
  } finally {
    await fh.close()
  }
}

const safeFile = (name: string) => basename(name).replace(/[^\w.\-]+/g, '_').slice(0, 180)

export function createBuiltinAi(deps: {
  dir: string
  /** Cartella dei modelli usata prima (profilo utente), se diversa: i modelli si possono copiare da lì. */
  previousDir?: string
  selected: () => string | null
  gpu: () => 'auto' | 'cpu'
  log: { info(m: string): void; error(m: string, e?: unknown): void }
  /** fetch del processo principale (rispetta proxy e impostazioni di rete di Electron). */
  fetch: typeof fetch
}) {
  let llama: Llama | null = null
  let llamaGpu: 'auto' | 'cpu' | null = null
  let model: Model | null = null
  let modelFile: string | null = null
  let loading: Promise<Model> | null = null
  let engine: BuiltinStatus['engine'] = 'off'
  let engineError: string | null = null
  let download: (BuiltinStatus['download'] & { controller: AbortController }) | null = null
  // Una richiesta alla volta: il modello usa tutta la memoria disponibile.
  let queue: Promise<unknown> = Promise.resolve()
  // Download annullati dall'utente (il file parziale si cancella); gli altri si possono riprendere.
  const cancelled = new WeakSet<object>()

  async function list(dir = deps.dir): Promise<BuiltinModelFile[]> {
    if (dir === deps.dir) await mkdir(deps.dir, { recursive: true })
    const out: BuiltinModelFile[] = []
    for (const f of await readdir(dir).catch(() => [] as string[])) {
      if (extname(f).toLowerCase() !== '.gguf') continue
      const s = await stat(join(dir, f)).catch(() => null)
      if (s?.isFile()) out.push({ file: f, bytes: s.size })
    }
    return out.sort((a, b) => a.file.localeCompare(b.file))
  }

  /** Modelli della cartella usata prima che non sono ancora nella cartella attuale. */
  async function previous(current: BuiltinModelFile[]): Promise<BuiltinStatus['previous']> {
    if (!deps.previousDir || deps.previousDir === deps.dir) return null
    const files = (await list(deps.previousDir)).filter((m) => !current.some((c) => c.file.toLowerCase() === m.file.toLowerCase()))
    return files.length ? { dir: deps.previousDir, files } : null
  }
  let copying = false
  let copyError: string | null = null

  const catalogPath = join(deps.dir, CATALOG_FILE)

  /** Crea il file del catalogo se manca (con i modelli consigliati come esempio) e lo legge. */
  async function catalog(): Promise<{ models: CatalogModel[]; problems: string[] }> {
    await mkdir(deps.dir, { recursive: true })
    let text = await readFile(catalogPath, 'utf8').catch(() => null)
    if (text === null) {
      text = defaultCatalog()
      await writeFile(catalogPath, text, { flag: 'wx' }).catch(() => {})
    }
    return parseCatalog(text)
  }

  async function partials(models: CatalogModel[]): Promise<Array<{ file: string; bytes: number }>> {
    const out: Array<{ file: string; bytes: number }> = []
    for (const r of models) {
      const st = await stat(join(deps.dir, `${r.file}.part`)).catch(() => null)
      if (st?.isFile() && st.size > 0) out.push({ file: r.file, bytes: st.size })
    }
    return out
  }

  async function unload() {
    const m = model
    model = null
    modelFile = null
    loading = null
    engine = 'off'
    engineError = null
    if (m) await m.dispose().catch(() => {})
  }

  async function ensureModel(): Promise<Model> {
    const file = deps.selected()
    if (!file) throw new AiCallError('request', 'Nessun modello scelto per l’AI integrata.')
    if (model && modelFile === file && llamaGpu === deps.gpu()) return model
    if (loading && modelFile === file) return loading
    await unload()
    modelFile = file
    engine = 'loading'
    loading = (async () => {
      const path = join(deps.dir, safeFile(file))
      try {
        if (!(await stat(path).catch(() => null))) throw new AiCallError('request', 'Il file del modello non c’è più nella cartella dei modelli.')
        const { getLlama } = (await import('node-llama-cpp')) as Nlc
        if (!llama || llamaGpu !== deps.gpu()) {
          if (llama) await llama.dispose().catch(() => {})
          llamaGpu = deps.gpu()
          // Solo binari già pronti: nessuna compilazione e nessun download durante l'uso.
          llama = await getLlama({ gpu: llamaGpu === 'cpu' ? false : 'auto', build: 'never', logLevel: 'error' as never })
        }
        const m = await llama.loadModel({ modelPath: path })
        model = m
        engine = 'ready'
        deps.log.info(`AI integrata pronta (${llama.gpu || 'processore'})`)
        return m
      } catch (e) {
        engine = 'error'
        engineError = e instanceof AiCallError ? e.message : loadErrorMessage(e)
        deps.log.error('AI integrata: caricamento non riuscito', e)
        loading = null
        modelFile = null
        throw e instanceof AiCallError ? e : new AiCallError('server', engineError)
      }
    })()
    return loading
  }

  const chat: ChatFn = (req) => {
    const run = queue.then(async () => {
      const m = await ensureModel()
      const { LlamaChatSession } = (await import('node-llama-cpp')) as Nlc
      const context = await m.createContext({ contextSize: { max: 8192 } })
      try {
        const session = new LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: req.system })
        const res = await session.promptWithMeta(req.user, {
          maxTokens: req.maxTokens,
          signal: req.signal,
          stopOnAbortSignal: true,
          temperature: 0.2,
          // Niente "ragionamento" esteso (Qwen3): risposte più rapide, nel formato richiesto.
          budgets: { thoughtTokens: 0 }
        })
        if (req.signal.aborted) throw new AiCallError('aborted', 'Tempo massimo superato.')
        const inputTokens = m.tokenize(`${req.system}\n${req.user}`).length
        const text = res.responseText.trim()
        return {
          text,
          model: (modelFile ?? 'modello').replace(/\.gguf$/i, ''),
          inputTokens,
          outputTokens: m.tokenize(text).length,
          refused: false,
          truncated: res.stopReason === 'maxTokens'
        }
      } finally {
        await context.dispose().catch(() => {})
      }
    })
    queue = run.catch(() => {})
    return run
  }

  return {
    chat,
    list,
    unload,

    catalogPath,

    async status(): Promise<BuiltinStatus> {
      const cat = await catalog()
      const models = await list()
      return {
        models,
        previous: copying ? null : await previous(models),
        copying,
        copyError,
        selected: deps.selected(),
        engine,
        engineError,
        gpu: llama ? (llama.gpu || null) : null,
        download: download ? { id: download.id, file: download.file, received: download.received, total: download.total, error: download.error, done: download.done } : null,
        recommended: cat.models,
        partials: await partials(cat.models),
        dir: deps.dir,
        catalog: { path: catalogPath, problems: cat.problems }
      }
    },

    /** Pronto per l'uso: c'è un modello scelto e il file esiste (il caricamento avviene alla prima richiesta). */
    async ready(): Promise<boolean> {
      const file = deps.selected()
      if (!file || engine === 'error') return false
      return !!(await stat(join(deps.dir, safeFile(file))).catch(() => null))
    },

    /** Aggiunge un modello al catalogo (file JSON nella cartella dei modelli). */
    async addToCatalog(entry: unknown) {
      await catalog()
      const text = await readFile(catalogPath, 'utf8').catch(() => null)
      let next: string
      try {
        next = addCatalogEntry(text, entry)
      } catch (e) {
        throw new UserFacingError(`Modello non aggiunto: ${e instanceof Error ? e.message : 'voce non valida'}.`, 'validation')
      }
      await writeFile(`${catalogPath}.tmp`, next)
      await rename(`${catalogPath}.tmp`, catalogPath)
      deps.log.info('AI integrata: modello aggiunto al catalogo')
    },

    /** Copia nella cartella attuale i modelli della cartella usata prima (la copia originale resta). */
    async copyPrevious(): Promise<number> {
      if (copying) throw new UserFacingError('La copia dei modelli è già in corso.', 'conflict')
      const prev = await previous(await list())
      if (!prev) return 0
      copying = true
      copyError = null
      try {
        for (const m of prev.files) {
          const dest = join(deps.dir, safeFile(m.file))
          await copyFile(join(prev.dir, m.file), `${dest}.part`)
          await rename(`${dest}.part`, dest)
        }
        deps.log.info(`AI integrata: copiati ${prev.files.length} modelli dalla cartella precedente`)
        return prev.files.length
      } catch (e) {
        copyError = `Copia dei modelli non riuscita: ${e instanceof Error ? e.message.slice(0, 160) : 'errore'}. Controlla lo spazio libero sul disco.`
        throw e
      } finally {
        copying = false
      }
    },

    /** Copia nella cartella dei modelli un file .gguf scelto dall'utente. */
    async addFile(src: string): Promise<string> {
      if (extname(src).toLowerCase() !== '.gguf') throw new UserFacingError('Scegli un file di modello .gguf.', 'validation')
      const s = await stat(src)
      if (s.size < 1024 * 1024 || s.size > MAX_MODEL_BYTES) throw new UserFacingError('Il file non sembra un modello valido (dimensione).', 'validation')
      if (!(await isGguf(src))) throw new UserFacingError('Il file non è un modello GGUF valido.', 'validation')
      await mkdir(deps.dir, { recursive: true })
      const name = safeFile(src)
      const dest = join(deps.dir, name)
      if (dest !== src) await copyFile(src, `${dest}.part`).then(() => rename(`${dest}.part`, dest))
      deps.log.info('AI integrata: modello aggiunto da file')
      return name
    },

    /** Scarica un modello del catalogo; il progresso si legge con status(). */
    async startDownload(id: string, onDone: (file: string) => void) {
      const rec = (await catalog()).models.find((m) => m.id === id)
      if (!rec) throw new UserFacingError('Modello non trovato.', 'validation')
      if (download && !download.done && !download.error) throw new UserFacingError('C’è già un download in corso.', 'conflict')
      const controller = new AbortController()
      download = { id, file: rec.file, received: 0, total: rec.bytes, error: null, done: false, controller }
      const d = download
      const dest = join(deps.dir, rec.file)
      const part = `${dest}.part`
      void (async () => {
        try {
          await mkdir(deps.dir, { recursive: true })
          // Un download interrotto riprende da dove era arrivato (richiesta "Range").
          const have = (await stat(part).catch(() => null))?.size ?? 0
          const resume = have > 0 && (rec.bytes === 0 || have < rec.bytes)
          const res = await deps.fetch(rec.url, {
            signal: controller.signal,
            ...(resume ? { headers: { Range: `bytes=${have}-` } } : {})
          })
          const partial = resume && res.status === 206
          if (!(res.ok || partial) || !res.body) throw new Error(`HTTP ${res.status}`)
          // Voce aggiunta a mano senza dimensione: si usa quella dichiarata dal server.
          const length = Number(res.headers.get('content-length')) || 0
          d.total = rec.bytes || (partial ? have + length : length)
          if (d.total > MAX_MODEL_BYTES) throw new Error('file troppo grande')
          d.received = partial ? have : 0
          const body = Readable.fromWeb(res.body as never)
          body.on('data', (chunk: Buffer) => {
            d.received += chunk.length
          })
          await pipeline(body, createWriteStream(part, { flags: partial ? 'a' : 'w' }), { signal: controller.signal })
          const size = (await stat(part)).size
          if ((rec.bytes && size !== rec.bytes) || size < 1024 * 1024 || !(await isGguf(part))) {
            await rm(part, { force: true }).catch(() => {})
            throw new Error('file incompleto o diverso da quello atteso')
          }
          await rename(part, dest)
          d.done = true
          deps.log.info('AI integrata: modello scaricato')
          onDone(rec.file)
        } catch (e) {
          if (cancelled.has(d)) {
            d.error = 'Download annullato.'
            await rm(part, { force: true }).catch(() => {})
          } else {
            // La parte già scaricata resta: premendo di nuovo "Scarica" si riprende da lì.
            d.error = 'Download interrotto: premi di nuovo Scarica per riprendere da dove si era fermato.'
          }
          deps.log.error('AI integrata: download non riuscito', e)
        }
      })()
    },

    cancelDownload() {
      if (download) cancelled.add(download)
      download?.controller.abort()
    },

    async remove(file: string) {
      const name = safeFile(file)
      if (modelFile === name) await unload()
      await rm(join(deps.dir, name), { force: true })
    },

    async dispose() {
      download?.controller.abort()
      await unload()
      if (llama) await llama.dispose().catch(() => {})
      llama = null
    }
  }
}

export type BuiltinAi = ReturnType<typeof createBuiltinAi>

/** Per i test: verifica che un file sia un GGUF leggendo solo i primi byte. */
export async function readMagic(path: string): Promise<string> {
  const s = createReadStream(path, { start: 0, end: 3 })
  let out = ''
  for await (const c of s) out += (c as Buffer).toString('latin1')
  return out
}

/** Spiegazione per l'utente di un caricamento non riuscito, con la causa vera (senza percorsi lunghi). */
export function loadErrorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e)
  const short = raw.replace(/\s+/g, ' ').slice(0, 200)
  if (/ENOENT|not found|Cannot find module/i.test(raw)) {
    return `Il modello non si è caricato: manca un file del motore dell'AI integrata nell'installazione (${short}). Reinstalla o aggiorna QUESITA.`
  }
  if (/memory|alloc|VRAM|out of/i.test(raw)) {
    return `Il modello non si è caricato: memoria insufficiente. Prova il modello più piccolo o l'uso del solo processore. (${short})`
  }
  return `Il modello non si è caricato: ${short}`
}
