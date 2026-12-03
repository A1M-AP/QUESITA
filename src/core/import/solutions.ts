/**
 * Collega un "file delle soluzioni" alle domande di una bozza di importazione.
 *
 * Il file delle soluzioni è letto con lo stesso parser del paniere: ogni sua domanda viene
 * associata alla domanda del paniere con la stessa sezione e lo stesso numero, e l'associazione
 * è accettata solo se anche il testo coincide. In mancanza di numero si cerca il testo.
 * Le risposte trovate restano "risposte del documento": non sono verificate.
 */
import { candidateAnswer } from './analyze'
import { fingerprint } from './normalize'
import type { ImportCandidate, ImportIssue } from './types'

export interface SolutionsStats {
  /** Domande del file delle soluzioni. */
  solutions: number
  /** Domande del paniere a cui è stata associata una soluzione. */
  matched: number
  /** Domande che hanno ricevuto una risposta dal file delle soluzioni. */
  answered: number
  /** Domande in cui la risposta del file differisce da quella già presente: segnalate, non sostituite. */
  conflicts: number
  /** Domande che il file delle soluzioni segnala come incerte. */
  flagged: number
  /** Domande del paniere senza soluzione corrispondente. */
  unmatchedQuestions: number
  /** Soluzioni senza domanda corrispondente nel paniere. */
  unmatchedSolutions: number
  /** Domande modificate a mano e quindi lasciate come sono. */
  skippedEdited: number
}

export interface SolutionsMerge {
  candidates: ImportCandidate[]
  stats: SolutionsStats
}

const MIN_PREFIX = 40

/** true se i due testi sono la stessa domanda (uno può continuare oltre l'altro). */
function sameQuestion(a: string, b: string): boolean {
  const fa = fingerprint(a)
  const fb = fingerprint(b)
  if (!fa || !fb) return false
  const n = Math.min(fa.length, fb.length, 120)
  if (n < Math.min(MIN_PREFIX, fa.length, fb.length)) return false
  return fa.slice(0, n) === fb.slice(0, n)
}

const words = (s: string) => s.split(/\s+/).filter(Boolean)
const norm = (w: string) => fingerprint(w)

/**
 * Nel file delle soluzioni la risposta aperta segue il testo della domanda senza un'etichetta.
 * Conoscendo il testo esatto dal paniere, si toglie la domanda e resta la risposta.
 * Restituisce null se il testo della domanda non si ritrova all'inizio del blocco.
 */
export function answerAfterQuestion(question: string, block: string): string | null {
  const q = words(question).map(norm).filter(Boolean)
  const b = words(block)
  if (q.length === 0) return null
  let qi = 0
  let bi = 0
  while (qi < q.length && bi < b.length) {
    const w = norm(b[bi]!)
    if (!w) {
      bi++
      continue
    }
    if (w === q[qi]) {
      qi++
      bi++
      continue
    }
    // Parole spezzate o unite in modo diverso nei due documenti.
    if (q[qi]!.startsWith(w)) {
      const joined = w + norm(b[bi + 1] ?? '')
      if (joined === q[qi]) {
        qi++
        bi += 2
        continue
      }
    }
    if (w.startsWith(q[qi]!) && w === q[qi]! + (q[qi + 1] ?? '')) {
      qi += 2
      bi++
      continue
    }
    return null
  }
  if (qi < q.length) return null
  return b.slice(bi).join(' ').trim()
}

const keyOf = (c: ImportCandidate) => (c.source.number ? `${c.source.section ?? ''}|${c.source.number}` : '')

export function mergeSolutions(candidates: ImportCandidate[], solutions: ImportCandidate[]): SolutionsMerge {
  const stats: SolutionsStats = {
    solutions: solutions.length,
    matched: 0,
    answered: 0,
    conflicts: 0,
    flagged: 0,
    unmatchedQuestions: 0,
    unmatchedSolutions: 0,
    skippedEdited: 0
  }
  const byKey = new Map<string, ImportCandidate>()
  for (const s of solutions) {
    const k = keyOf(s)
    if (k && !byKey.has(k)) byKey.set(k, s)
  }
  const used = new Set<ImportCandidate>()
  const findByText = (c: ImportCandidate) => solutions.find((s) => !used.has(s) && sameQuestion(c.text, s.text))

  const merged = candidates.map((orig) => {
    let sol = byKey.get(keyOf(orig))
    if (sol && (used.has(sol) || !sameQuestion(orig.text, sol.text))) sol = undefined
    sol ??= findByText(orig)
    if (!sol) {
      stats.unmatchedQuestions++
      return orig
    }
    used.add(sol)
    stats.matched++
    if (orig.edited) {
      stats.skippedEdited++
      return orig
    }

    const c: ImportCandidate = {
      ...orig,
      options: orig.options.map((o) => ({ ...o })),
      issues: orig.issues.filter((i) => i.code !== 'solution_mismatch')
    }
    const issue = (code: ImportIssue['code'], severity: ImportIssue['severity'], message: string) =>
      c.issues.push({ code, severity, message })
    const before = candidateAnswer(c)
    let found = ''

    // Il paniere ha le opzioni senza lettere e la loro divisione è incerta: se il file delle soluzioni
    // ha le stesse parole con opzioni ben separate (A, B, C…), si usa la sua divisione.
    if (adoptStructure(c, sol)) {
      issue('structure_from_solutions', 'info', 'Testo e opzioni sono stati divisi come nel file delle soluzioni.')
    }
    if (c.kind === 'multiple_choice') {
      const correct = sol.options.filter((o) => o.isOriginalCorrect)
      const idx = correct.map((o) => c.options.findIndex((co) => sameOption(co.text, o.text)))
      if (correct.length > 0 && idx.every((i) => i >= 0)) {
        found = idx.map((i) => String.fromCharCode(65 + i)).join(', ')
      } else if (correct.length > 0) {
        issue(
          'solution_mismatch',
          'warning',
          'Le opzioni del file delle soluzioni non coincidono con quelle del paniere: la risposta non è stata applicata.'
        )
      }
      if (found && !before) {
        for (const i of idx) c.options[i]!.isOriginalCorrect = true
      }
    } else {
      const fromBlock = answerAfterQuestion(c.text, `${sol.text}\n${sol.originalAnswerText}`)
      found = (fromBlock ?? sol.originalAnswerText).trim()
      if (fromBlock === null && found) {
        issue(
          'estimated_split',
          'warning',
          'Nel file delle soluzioni il confine tra domanda e risposta è stimato: controlla che la risposta sia completa.'
        )
      }
      if (found && !before) c.originalAnswerText = found
    }

    if (found) {
      if (before && before.toLowerCase() !== found.toLowerCase()) {
        stats.conflicts++
        issue(
          'answer_conflict',
          'warning',
          `Il file delle soluzioni indica una risposta diversa (${c.kind === 'open' ? 'testo diverso' : found}) da quella già trovata (${c.kind === 'open' ? 'testo del paniere' : before}). Controlla quale tenere.`
        )
      } else if (!before) {
        stats.answered++
        c.answerSource = 'solutions_file'
        c.extractedAnswer = candidateAnswer(c)
      }
    }

    const explanation = sol.notes.trim()
    if (explanation && !c.notes.includes(explanation)) c.notes = c.notes ? `${c.notes}\n\n${explanation}` : explanation
    const flag = sol.issues.find((i) => i.code === 'flagged_in_source')
    if (flag && !c.issues.some((i) => i.code === 'flagged_in_source')) {
      stats.flagged++
      issue('flagged_in_source', 'warning', 'Il file delle soluzioni segnala questa risposta come incerta o da verificare.')
    }
    return c
  })
  stats.unmatchedSolutions = solutions.filter((s) => !used.has(s)).length
  return { candidates: merged, stats }
}

// Le lettere interne ("a) …", "b) …") si ignorano: nel paniere possono essere state lette come opzioni.
const fullText = (text: string, options: Array<{ text: string }>) =>
  fingerprint([text, ...options.map((o) => o.text)].join(' ').replace(/(^|\s)\(?[a-zA-Z]\)\s/g, ' '))

/** Usa domanda e opzioni del file delle soluzioni quando contengono esattamente le stesse parole del paniere. */
function adoptStructure(c: ImportCandidate, sol: ImportCandidate): boolean {
  if (sol.kind !== 'multiple_choice' || sol.options.length < 2 || !sol.options.some((o) => o.isOriginalCorrect)) return false
  const sameOptions =
    c.options.length === sol.options.length && c.options.every((o, i) => sameOption(o.text, sol.options[i]!.text))
  if (sameOptions) return false
  if (fullText(c.text, c.options) !== fullText(sol.text, sol.options)) return false
  c.kind = 'multiple_choice'
  c.text = sol.text
  c.options = sol.options.map((o) => ({ text: o.text, isOriginalCorrect: false }))
  c.issues = c.issues.filter((i) => i.code !== 'single_option')
  return true
}

/** Confronto delle opzioni; per opzioni fatte solo di simboli ("=", "==") conta il testo esatto. */
function sameOption(a: string, b: string): boolean {
  const key = (s: string) => fingerprint(s) || s.trim().replace(/\s+/g, ' ').toLowerCase()
  const fa = key(a)
  return !!fa && fa === key(b)
}

/** Riepilogo leggibile, mostrato nelle note della bozza. */
export function describeSolutions(fileName: string, s: SolutionsStats): string {
  const parts = [
    `File delle soluzioni "${fileName}": ${s.matched} domande su ${s.matched + s.unmatchedQuestions} associate, ${s.answered} risposte aggiunte.`
  ]
  if (s.conflicts) parts.push(`${s.conflicts} risposte diverse da quelle già presenti, segnalate senza sostituirle.`)
  if (s.flagged) parts.push(`${s.flagged} risposte segnalate come incerte dal documento.`)
  if (s.unmatchedSolutions) parts.push(`${s.unmatchedSolutions} soluzioni senza domanda corrispondente.`)
  if (s.skippedEdited) parts.push(`${s.skippedEdited} domande già modificate a mano lasciate invariate.`)
  parts.push('Le risposte del file non sono verificate: restano da controllare.')
  return parts.join(' ')
}

/** Domanda già salvata senza risposta, nella forma minima che serve per abbinarla alle soluzioni. */
export interface UnansweredQuestion {
  id: string
  kind: 'multiple_choice' | 'open'
  text: string
  options: Array<{ text: string }>
  notes: string
}

export interface ExistingAnswer {
  id: string
  /** Lettere delle opzioni giuste (scelta multipla) o testo della risposta (aperta). */
  correctPositions: number[]
  answerText: string
  notes: string
}

/**
 * Abbina un file delle soluzioni a domande già salvate senza risposta (solo per testo).
 * Restituisce le risposte da applicare; le domande con opzioni non coincidenti restano senza.
 */
export function answersForExisting(
  questions: UnansweredQuestion[],
  solutions: ImportCandidate[]
): { answers: ExistingAnswer[]; stats: SolutionsStats } {
  const asCandidates: ImportCandidate[] = questions.map((q) => ({
    key: q.id,
    include: true,
    kind: q.kind,
    text: q.text,
    options: q.options.map((o) => ({ text: o.text, isOriginalCorrect: false })),
    originalAnswerText: '',
    notes: q.notes,
    answerSource: 'none',
    source: {},
    confidence: 1,
    issues: [],
    duplicate: null,
    edited: false
  }))
  const merged = mergeSolutions(asCandidates, solutions)
  const answers: ExistingAnswer[] = []
  for (const c of merged.candidates) {
    if (c.answerSource !== 'solutions_file') continue
    answers.push({
      id: c.key,
      correctPositions: c.options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : [])),
      answerText: c.kind === 'open' ? c.originalAnswerText : '',
      notes: c.notes
    })
  }
  return { answers, stats: merged.stats }
}
