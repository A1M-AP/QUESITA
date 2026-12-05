/** Dati dell'AI integrata condivisi tra processo principale e interfaccia. */

/** Modelli consigliati: file Q4_K_M ufficiali su Hugging Face, licenza Apache 2.0 (controllati a dicembre 2026). */
export const RECOMMENDED_MODELS = [
  {
    id: 'qwen3-8b',
    name: 'Qwen3 8B',
    note: 'Consigliato con una scheda video da 6 GB o più (es. GTX 1080). Buono in italiano.',
    file: 'Qwen3-8B-Q4_K_M.gguf',
    url: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf',
    bytes: 5_027_783_488,
    license: 'Apache 2.0'
  },
  {
    id: 'qwen3-4b',
    name: 'Qwen3 4B',
    note: 'Più leggero e veloce, per PC senza scheda video dedicata o con poca memoria.',
    file: 'Qwen3-4B-Q4_K_M.gguf',
    url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf',
    bytes: 2_497_280_256,
    license: 'Apache 2.0'
  }
] as const

/** Modello che si può scaricare: consigliato da QUESITA o aggiunto dall'utente nel catalogo. */
export interface CatalogModel {
  id: string
  name: string
  note: string
  file: string
  url: string
  /** Dimensione esatta attesa; 0 se non indicata (voci aggiunte a mano). */
  bytes: number
  license: string
  custom: boolean
}

export interface BuiltinModelFile {
  file: string
  bytes: number
}

export interface BuiltinStatus {
  models: BuiltinModelFile[]
  selected: string | null
  /** Stato del motore: spento, in caricamento, pronto, errore. */
  engine: 'off' | 'loading' | 'ready' | 'error'
  engineError: string | null
  /** Scheda video usata ("vulkan", "cuda"…) oppure null se solo processore. */
  gpu: string | null
  download: { id: string; file: string; received: number; total: number; error: string | null; done: boolean } | null
  recommended: CatalogModel[]
  /** File del catalogo dei modelli (modificabile a mano) e problemi trovati leggendolo. */
  catalog: { path: string; problems: string[] }
  /** Download interrotti che si possono riprendere: file e byte già scaricati. */
  partials: Array<{ file: string; bytes: number }>
  /** Cartella dei modelli: si possono aggiungere file .gguf anche copiandoli qui a mano. */
  dir: string
  /** Modelli rimasti nella cartella usata prima (profilo utente) e non ancora copiati qui. */
  previous: { dir: string; files: BuiltinModelFile[] } | null
  /** Copia dei modelli dalla cartella precedente in corso. */
  copying: boolean
  copyError: string | null
}

