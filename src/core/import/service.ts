/**
 * Casi d'uso dell'importazione: bozza revisionabile, modifiche, conferma in un'unica transazione.
 */
import { z } from 'zod'
import { UserFacingError, notFound } from '../errors'
import { QUESTION_KINDS, questionInput, type Id } from '../model'
import type { QuesitaRepository, QuestionProvenance } from '../repository'
import { letterIndex } from './normalize'
import { RULE_FLAG } from './ruleAnswers'
import { analyzeCandidates, candidateAnswer, hasErrors, type ExistingQuestion } from './analyze'
import { csvToCandidates } from './csv'
import { describeSolutions, mergeSolutions, type SolutionsStats } from './solutions'
import type { CsvRole, CsvState, DocumentReport, ImportCandidate, ImportFileKind } from './types'

export interface ImportDraft {
  candidates: ImportCandidate[]
  report: DocumentReport
  csv: CsvState | null
  archiveOriginal: boolean
  /** File delle soluzioni collegati alla bozza, nell'ordine in cui sono stati aggiunti. */
  solutions?: SolutionsRecord[]
}

export interface SolutionsRecord {
  fileName: string
  fileSha256: string
  addedAt: string
  stats: SolutionsStats
}

export interface ImportBatch {
  id: Id
  paniereId: Id
  fileName: string
  fileKind: ImportFileKind
  fileSha256: string
  fileSize: number
  status: 'draft' | 'committed' | 'cancelled'
  storedFile: string | null
  createdAt: string
  updatedAt: string
  committedAt: string | null
}

export interface ImportSummary {
  imported: number
  excluded: number
  duplicatesSkipped: number
  withoutAnswer: number
}

/** Persistenza delle importazioni (adattatore SQLite in src/db/importStore.ts). */
export interface ImportStore {
  createBatch(b: Omit<ImportBatch, 'id' | 'createdAt' | 'updatedAt' | 'committedAt' | 'status'>, draft: ImportDraft): ImportBatch
  getBatch(id: Id): ImportBatch | null
  getDraft(id: Id): ImportDraft | null
  saveDraft(id: Id, draft: ImportDraft): void
  listBatches(status: ImportBatch['status']): ImportBatch[]
  setStoredFile(id: Id, path: string | null): void
  /** Esegue fn in una transazione e marca il lotto come importato. */
  commit(id: Id, summary: ImportSummary, fn: () => void): void
  cancel(id: Id): void
  findBySha(paniereId: Id, sha256: string): ImportBatch | null
  existingQuestions(paniereId: Id): ExistingQuestion[]
}

const MAX_CANDIDATES = 5000

const candidateSchema = z.object({
  key: z.string().min(1).max(100),
  include: z.boolean(),
  kind: z.enum(QUESTION_KINDS),
  text: z.string().max(20_000),
  options: z.array(z.object({ text: z.string().max(20_000), isOriginalCorrect: z.boolean() })).max(26),
  originalAnswerText: z.string().max(20_000),
  notes: z.string().max(20_000),
  duplicateAction: z.enum(['skip', 'import']).nullable(),
  edited: z.boolean()
})
export type CandidateEdit = z.input<typeof candidateSchema>

export function formatSourceRef(kind: ImportFileKind, c: ImportCandidate): string {
  if (kind === 'csv') return c.source.line ? `riga ${c.source.line}` : ''
  const parts: string[] = []
  if (c.source.page) parts.push(`pag. ${c.source.page}`)
  if (c.source.section) parts.push(c.source.section)
  if (c.source.number) parts.push(`domanda ${c.source.number}`)
  return parts.join(', ')
}

/** Segnalazioni dell'importazione conservate sulla domanda, utili alla verifica. */
const KEPT_FLAGS: string[] = [
  'flagged_in_source',
  'answer_conflict',
  'solution_mismatch',
  'key_ambiguous',
  'answer_text_unmatched',
  'estimated_split'
]

/**
 * Domanda con la risposta assegnata dalla regola del documento ("la A è sempre quella esatta"): lo si annota sulla
 * domanda, con l'opzione scelta, così dopo l'importazione si può ancora togliere quella risposta.
 */
function ruleFlag(c: ImportCandidate): Array<{ code: string; message: string; option: number }> {
  if (c.kind !== 'multiple_choice' || c.answerSource !== 'document_rule') return []
  const option = c.options.findIndex((o) => o.isOriginalCorrect)
  if (option < 0) return []
  return [{ code: RULE_FLAG, message: 'Risposta assegnata dalla regola del documento, non indicata accanto alla domanda.', option }]
}

export interface ImportHooks {
  /** Chiamato dopo la conferma, con le domande appena salvate (es. per accodarle alla verifica). */
  onImported?(questionIds: Id[]): void
}

export function createImportService(store: ImportStore, repo: QuesitaRepository, hooks: ImportHooks = {}) {
  const requireBatch = (id: unknown) => {
    const b = typeof id === 'string' ? store.getBatch(id) : null
    if (!b) throw notFound('Importazione')
    return b
  }
  const requireDraft = (id: unknown) => {
    const b = requireBatch(id)
    if (b.status !== 'draft') {
      throw new UserFacingError('Questa importazione è già stata completata o annullata.', 'conflict')
    }
    return { batch: b, draft: store.getDraft(b.id)! }
  }
  const view = (batch: ImportBatch, draft: ImportDraft | null) => {
    const paniere = repo.getPaniere(batch.paniereId)
    const subject = paniere?.subjectId ? repo.getSubject(paniere.subjectId) : null
    const course = paniere?.courseId ? repo.getCourse(paniere.courseId) : null
    return {
      batch,
      draft,
      path: { paniere: paniere?.name ?? '', subject: subject?.name ?? '', course: course?.name ?? '' }
    }
  }

  return {
    /** Crea una bozza da domande già estratte dal file (nel processo principale). */
    start(input: {
      paniereId: Id
      fileName: string
      fileKind: ImportFileKind
      fileSha256: string
      fileSize: number
      candidates: ImportCandidate[]
      report: DocumentReport
      csv: CsvState | null
      archiveOriginal: boolean
    }) {
      if (!repo.getPaniere(input.paniereId)) throw notFound('Paniere')
      if (input.candidates.length > MAX_CANDIDATES) {
        throw new UserFacingError(
          `Il file contiene ${input.candidates.length} domande: il massimo per importazione è ${MAX_CANDIDATES}. Dividi il file.`,
          'validation'
        )
      }
      const prepared = input.candidates.map((c) => ({ ...c, extractedAnswer: candidateAnswer(c) }))
      const candidates = analyzeCandidates(prepared, store.existingQuestions(input.paniereId))
      const batch = store.createBatch(
        {
          paniereId: input.paniereId,
          fileName: input.fileName,
          fileKind: input.fileKind,
          fileSha256: input.fileSha256,
          fileSize: input.fileSize,
          storedFile: null
        },
        { candidates, report: input.report, csv: input.csv, archiveOriginal: input.archiveOriginal }
      )
      return view(batch, store.getDraft(batch.id))
    },

    get(id: unknown) {
      const b = requireBatch(id)
      return view(b, b.status === 'draft' ? store.getDraft(b.id) : null)
    },

    listDrafts() {
      return store.listBatches('draft').map((b) => {
        const v = view(b, store.getDraft(b.id))
        return { batch: b, path: v.path, count: v.draft?.candidates.length ?? 0 }
      })
    },

    listRecent() {
      return store
        .listBatches('committed')
        .slice(0, 20)
        .map((b) => ({ batch: b, path: view(b, null).path }))
    },

    findPrevious(paniereId: Id, sha256: string) {
      return store.findBySha(paniereId, sha256)
    },

    /** Applica le modifiche fatte nell'anteprima e ricalcola problemi e duplicati. */
    update(id: unknown, edits: unknown) {
      const { batch, draft } = requireDraft(id)
      const list = z.array(candidateSchema).max(MAX_CANDIDATES).parse(edits)
      const byKey = new Map(draft.candidates.map((c) => [c.key, c]))
      const next = list.map((e) => {
        const prev = byKey.get(e.key)
        if (!prev) throw new UserFacingError('La bozza è cambiata: ricarica la pagina.', 'conflict')
        return {
          ...prev,
          include: e.include,
          kind: e.kind,
          text: e.text,
          options: e.options,
          originalAnswerText: e.originalAnswerText,
          notes: e.notes,
          edited: prev.edited || e.edited,
          duplicate: prev.duplicate && e.duplicateAction ? { ...prev.duplicate, action: e.duplicateAction } : prev.duplicate
        }
      })
      const candidates = analyzeCandidates(next, store.existingQuestions(batch.paniereId))
      const saved = { ...draft, candidates }
      store.saveDraft(batch.id, saved)
      return view(batch, saved)
    },

    /**
     * Collega un file delle soluzioni (già letto e analizzato nel processo principale).
     * Le risposte vengono aggiunte solo dove mancano; le differenze sono segnalate, mai sovrascritte.
     */
    addSolutions(id: unknown, input: { fileName: string; fileSha256: string; candidates: ImportCandidate[] }) {
      const { batch, draft } = requireDraft(id)
      if (draft.solutions?.some((s) => s.fileSha256 === input.fileSha256)) {
        throw new UserFacingError('Questo file delle soluzioni è già stato aggiunto a questa importazione.', 'conflict')
      }
      if (input.candidates.length === 0) {
        throw new UserFacingError('Nel file delle soluzioni non sono state riconosciute domande.', 'validation')
      }
      const merged = mergeSolutions(draft.candidates, input.candidates)
      if (merged.stats.matched === 0) {
        throw new UserFacingError(
          'Nessuna domanda del file delle soluzioni corrisponde alle domande di questa importazione. Controlla di aver scelto il file giusto.',
          'validation'
        )
      }
      const candidates = analyzeCandidates(merged.candidates, store.existingQuestions(batch.paniereId))
      const record: SolutionsRecord = {
        fileName: input.fileName,
        fileSha256: input.fileSha256,
        addedAt: new Date().toISOString(),
        stats: merged.stats
      }
      const saved: ImportDraft = {
        ...draft,
        candidates,
        solutions: [...(draft.solutions ?? []), record],
        report: { ...draft.report, notes: [...draft.report.notes, describeSolutions(input.fileName, merged.stats)] }
      }
      store.saveDraft(batch.id, saved)
      return view(batch, saved)
    },

    /** Sostituisce alcune domande della bozza con la divisione proposta dall'AI (già controllata). */
    applyRepairs(id: unknown, repaired: ImportCandidate[]) {
      const { batch, draft } = requireDraft(id)
      const byKey = new Map(repaired.map((c) => [c.key, c]))
      const next = draft.candidates.map((c) => (byKey.has(c.key) && !c.edited ? byKey.get(c.key)! : c))
      const candidates = analyzeCandidates(next, store.existingQuestions(batch.paniereId))
      const saved = { ...draft, candidates }
      store.saveDraft(batch.id, saved)
      return view(batch, saved)
    },

    /** Cambia la mappatura delle colonne CSV: le domande vengono rilette dal file. */
    setCsvRoles(id: unknown, roles: unknown) {
      const { batch, draft } = requireDraft(id)
      if (!draft.csv) throw new UserFacingError('La mappatura delle colonne vale solo per i file CSV.', 'validation')
      const parsed = z
        .array(z.enum(['question', 'option', 'answer', 'notes', 'kind', 'ignore'] as [CsvRole, ...CsvRole[]]))
        .length(draft.csv.roles.length)
        .parse(roles)
      if (parsed.filter((r) => r === 'question').length !== 1) {
        throw new UserFacingError('Scegli esattamente una colonna come "Domanda".', 'validation')
      }
      if (parsed.filter((r) => r === 'answer').length > 1) {
        throw new UserFacingError('Scegli al massimo una colonna come "Risposta".', 'validation')
      }
      const csv = { ...draft.csv, roles: parsed }
      const raw = csvToCandidates(csv).map((c) => ({ ...c, extractedAnswer: candidateAnswer(c) }))
      const candidates = analyzeCandidates(raw, store.existingQuestions(batch.paniereId))
      const saved = { ...draft, csv, candidates, solutions: [] }
      store.saveDraft(batch.id, saved)
      return view(batch, saved)
    },

    /**
     * Regola "la risposta X è sempre quella esatta" (banche dati dei concorsi): vale solo per le domande a scelta
     * multipla senza un'altra risposta e non modificate a mano. Con null la regola si toglie.
     */
    setAnswerRule(id: unknown, letter: unknown) {
      const { batch, draft } = requireDraft(id)
      const rule = letter === null ? null : z.string().regex(/^[A-Z]$/, 'Lettera non valida').parse(letter)
      const idx = rule ? letterIndex(rule) : -1
      const next = draft.candidates.map((c) => {
        if (c.kind !== 'multiple_choice' || c.edited) return c
        const fromRule = c.answerSource === 'document_rule'
        if (!fromRule && (c.answerSource !== 'none' || c.options.some((o) => o.isOriginalCorrect))) return c
        if (!rule || idx >= c.options.length) {
          return fromRule ? { ...c, answerSource: 'none' as const, options: c.options.map((o) => ({ ...o, isOriginalCorrect: false })) } : c
        }
        return { ...c, answerSource: 'document_rule' as const, options: c.options.map((o, i) => ({ ...o, isOriginalCorrect: i === idx })) }
      })
      const candidates = analyzeCandidates(next, store.existingQuestions(batch.paniereId))
      const saved: ImportDraft = { ...draft, candidates, report: { ...draft.report, answerRule: rule, detectedAnswerRule: null } }
      store.saveDraft(batch.id, saved)
      return view(batch, saved)
    },

    /**
     * Salva le domande incluse in un'unica transazione.
     * Con splitSections, le domande di ogni sezione (es. "Diritto penale") vanno in un paniere con quel nome,
     * nello stesso corso e materia del paniere scelto; quelle senza sezione restano nel paniere scelto.
     */
    commit(id: unknown, options: { splitSections?: boolean } = {}) {
      const { batch, draft } = requireDraft(id)
      if (!repo.getPaniere(batch.paniereId)) throw notFound('Paniere')
      const included = draft.candidates.filter((c) => c.include)
      if (included.length === 0) {
        throw new UserFacingError('Nessuna domanda selezionata per l’importazione.', 'validation')
      }
      const blocked = included.filter(hasErrors)
      if (blocked.length) {
        throw new UserFacingError(
          `${blocked.length} domande selezionate hanno problemi da risolvere (in rosso). Correggile o escludile.`,
          'validation'
        )
      }
      const target = repo.getPaniere(batch.paniereId)!
      const split = options.splitSections === true && new Set(included.map((c) => c.source.section).filter(Boolean)).size > 1
      const valid = included.map((c, i) => {
        const r = questionInput.safeParse({
          paniereId: batch.paniereId,
          kind: c.kind,
          text: c.text,
          originalAnswerText: c.kind === 'open' ? c.originalAnswerText : '',
          notes: c.notes,
          options: c.kind === 'multiple_choice' ? c.options : []
        })
        if (!r.success) {
          const msg = r.error.issues[0]?.message ?? 'dati non validi'
          throw new UserFacingError(`Domanda n. ${i + 1} non valida: ${msg}`, 'validation')
        }
        return { input: r.data, candidate: c }
      })
      const summary: ImportSummary = {
        imported: valid.length,
        excluded: draft.candidates.length - included.length,
        duplicatesSkipped: draft.candidates.filter((c) => c.duplicate && !c.include).length,
        withoutAnswer: valid.filter((v) => !candidateAnswer(v.candidate)).length
      }
      const solutionsName = draft.solutions?.at(-1)?.fileName ?? ''
      const questionIds: Id[] = []
      const createdPanieri: Array<{ id: Id; name: string; count: number }> = []
      store.commit(batch.id, summary, () => {
        const bySection = new Map<string, Id>()
        // Il paniere creato apposta per questo file (vuoto, con il nome del file) diventa quello della prima sezione.
        const stem = batch.fileName.replace(/\.[^.]+$/, '').slice(0, 200)
        let reusable = split && target.name === stem && store.existingQuestions(batch.paniereId).length === 0
        const paniereFor = (section: string | undefined): Id => {
          if (!split || !section) return batch.paniereId
          const known = bySection.get(section)
          if (known) return known
          // Si riusa un paniere con lo stesso nome nello stesso posto, altrimenti se ne crea uno.
          const same = repo
            .listAllPanieri()
            .find((p) => p.name.toLowerCase() === section.toLowerCase() && p.subjectId === target.subjectId && p.courseId === target.courseId)
          if (!same && reusable) {
            reusable = false
            repo.updatePaniere(target.id, { name: section.slice(0, 200), subjectId: target.subjectId, courseId: target.courseId, description: target.description })
            bySection.set(section, target.id)
            createdPanieri.push({ id: target.id, name: section, count: 0 })
            return target.id
          }
          const pid =
            same?.id ??
            repo.createPaniere({ name: section.slice(0, 200), subjectId: target.subjectId, courseId: target.courseId, description: `Dal file ${batch.fileName}`.slice(0, 2000) }).id
          bySection.set(section, pid)
          createdPanieri.push({ id: pid, name: section, count: 0 })
          return pid
        }
        for (const { input: parsed, candidate } of valid) {
          const pid = paniereFor(candidate.source.section)
          const input = { ...parsed, paniereId: pid }
          const entry = createdPanieri.find((p) => p.id === pid)
          if (entry) entry.count++
          const provenance: QuestionProvenance = {
            origin: batch.fileKind,
            batchId: batch.id,
            ref: [
              formatSourceRef(batch.fileKind, candidate),
              candidate.answerSource === 'solutions_file' && solutionsName ? `risposta da "${solutionsName}"` : ''
            ]
              .filter(Boolean)
              .join(' · '),
            confidence: candidate.confidence,
            extractedAnswer: candidate.extractedAnswer ?? '',
            flags: [
              ...candidate.issues.filter((i) => KEPT_FLAGS.includes(i.code)).map((i) => ({ code: i.code, message: i.message })),
              ...ruleFlag(candidate)
            ]
          }
          questionIds.push(repo.insertQuestion(input, provenance))
        }
      })
      hooks.onImported?.(questionIds)
      return { batch: store.getBatch(batch.id)!, summary, questionIds, panieri: createdPanieri }
    },

    cancel(id: unknown) {
      const { batch } = requireDraft(id)
      store.cancel(batch.id)
    }
  }
}

export type ImportService = ReturnType<typeof createImportService>
