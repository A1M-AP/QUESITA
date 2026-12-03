/**
 * Tipi dell'importazione. Tutto ciò che arriva da un file è un DATO non attendibile:
 * non viene mai interpretato come istruzione.
 */
import type { QuestionKind } from '../model'

export type ImportFileKind = 'csv' | 'pdf'

export type IssueCode =
  | 'no_options'
  | 'single_option'
  | 'no_answer'
  | 'answer_conflict'
  | 'multiple_marked'
  | 'answer_out_of_range'
  | 'answer_text_unmatched'
  | 'duplicate_in_file'
  | 'duplicate_existing'
  | 'empty_text'
  | 'long_text'
  | 'numbering_gap'
  | 'key_ambiguous'
  | 'flagged_in_source'
  | 'unlettered_options'
  | 'estimated_split'
  | 'solution_mismatch'
  | 'structure_from_solutions'
  | 'structure_from_ai'

export type IssueSeverity = 'error' | 'warning' | 'info'

export interface ImportIssue {
  code: IssueCode
  severity: IssueSeverity
  message: string
}

export interface CandidateOption {
  text: string
  isOriginalCorrect: boolean
}

/** Dove si trova la domanda nel file di origine. */
export interface SourceRef {
  page?: number
  line?: number
  /** Numero della domanda nel documento, se presente. */
  number?: number
  /** Sezione del documento (es. "Lezione 002"), se presente. */
  section?: string
}

/** Come è stata trovata la risposta nel documento. */
export type AnswerSource =
  | 'marked'
  | 'answer_line'
  | 'answer_key'
  | 'inline'
  | 'solutions_file'
  | 'csv_column'
  | 'document_rule'
  | 'none'

/** Per le domande già presenti: mantenere solo quella esistente o importare anche la nuova. Mai sovrascrivere. */
export type DuplicateAction = 'skip' | 'import'

export interface DuplicateInfo {
  questionId: string
  text: string
  /** true se la risposta originale salvata coincide con quella trovata nel file. */
  sameAnswer: boolean
  existingAnswer: string
  action: DuplicateAction
}

export interface ImportCandidate {
  key: string
  include: boolean
  kind: QuestionKind
  text: string
  options: CandidateOption[]
  originalAnswerText: string
  /** Note o spiegazioni presenti nel file (CSV), salvate come note della domanda. */
  notes: string
  answerSource: AnswerSource
  source: SourceRef
  /** 0..1, calcolata dall'analisi strutturale (non è una verifica del contenuto). */
  confidence: number
  issues: ImportIssue[]
  duplicate: DuplicateInfo | null
  /** true se l'utente ha modificato la domanda nell'anteprima. */
  edited: boolean
  /** Risposta come trovata nel file (es. "B"), registrata prima di ogni modifica. */
  extractedAnswer?: string
}

export interface DocumentReport {
  pageCount: number
  /** Pagine senza testo estraibile (probabilmente scansionate). */
  pagesWithoutText: number[]
  notes: string[]
  /** Lettera che il documento dichiara sempre esatta (es. "A"), oppure scelta nell'anteprima. */
  answerRule?: string | null
  /** Regola dichiarata dal documento ma non applicata (da confermare nell'anteprima). */
  detectedAnswerRule?: string | null
  /** Sezioni (materie) trovate nel documento, nell'ordine. */
  sections?: string[]
}

export type CsvRole = 'question' | 'option' | 'answer' | 'notes' | 'kind' | 'ignore'

export interface CsvState {
  delimiter: string
  hasHeader: boolean
  headers: string[]
  rows: string[][]
  roles: CsvRole[]
}
