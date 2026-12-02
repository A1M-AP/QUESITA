/**
 * Controlli strutturali sulle domande da importare: problemi, confidenza e duplicati.
 * La confidenza misura quanto è affidabile l'ESTRAZIONE, non la correttezza della risposta.
 */
import { fingerprint } from './normalize'
import type { ImportCandidate, ImportIssue, IssueCode } from './types'

export interface ExistingQuestion {
  id: string
  text: string
  /** Risposta originale salvata, in forma leggibile (es. "B" o il testo). */
  answer: string
}

/** Problemi che dipendono dal contenuto attuale e vengono ricalcolati a ogni modifica. */
const DERIVED: IssueCode[] = [
  'empty_text',
  'no_options',
  'no_answer',
  'multiple_marked',
  'long_text',
  'duplicate_in_file',
  'duplicate_existing'
]

const PENALTY: Partial<Record<IssueCode, number>> = {
  no_answer: 0.25,
  answer_conflict: 0.5,
  answer_out_of_range: 0.5,
  answer_text_unmatched: 0.3,
  single_option: 0.35,
  no_options: 0.35,
  key_ambiguous: 0.3,
  long_text: 0.15,
  multiple_marked: 0.1,
  numbering_gap: 0.1,
  empty_text: 1
}

export function candidateAnswer(c: Pick<ImportCandidate, 'kind' | 'options' | 'originalAnswerText'>): string {
  if (c.kind === 'open') return c.originalAnswerText.trim()
  return c.options
    .flatMap((o, i) => (o.isOriginalCorrect ? [String.fromCharCode(65 + i)] : []))
    .join(', ')
}

export function hasErrors(c: ImportCandidate): boolean {
  return c.issues.some((i) => i.severity === 'error')
}

export function analyzeCandidates(candidates: ImportCandidate[], existing: ExistingQuestion[]): ImportCandidate[] {
  const existingByFp = new Map<string, ExistingQuestion>()
  for (const e of existing) {
    const fp = fingerprint(e.text)
    if (fp && !existingByFp.has(fp)) existingByFp.set(fp, e)
  }
  const seenInFile = new Map<string, number>()

  return candidates.map((orig, idx) => {
    const c: ImportCandidate = { ...orig, options: orig.options.map((o) => ({ ...o })) }
    // Dopo una modifica manuale i problemi di estrazione sono considerati risolti dall'utente.
    const kept = c.edited ? [] : c.issues.filter((i) => !DERIVED.includes(i.code))
    const issues: ImportIssue[] = [...kept]
    const add = (code: IssueCode, severity: ImportIssue['severity'], message: string) =>
      issues.push({ code, severity, message })

    if (!c.text.trim()) add('empty_text', 'error', 'Il testo della domanda è vuoto.')
    if (c.text.length > 3000) add('long_text', 'warning', 'Il testo è molto lungo: potrebbe includere più domande unite.')
    if (c.kind === 'multiple_choice' && c.options.length < 2) {
      add('no_options', 'error', 'Una domanda a scelta multipla richiede almeno 2 opzioni.')
    }
    const answer = candidateAnswer(c)
    if (!answer) {
      add('no_answer', 'warning', 'Nel documento non è stata trovata una risposta per questa domanda.')
    } else if (c.kind === 'multiple_choice' && answer.includes(',')) {
      add('multiple_marked', 'info', 'Sono indicate più opzioni corrette.')
    }

    const fp = fingerprint(c.text)
    if (fp) {
      const prev = seenInFile.get(fp)
      if (prev !== undefined) {
        add('duplicate_in_file', 'warning', `Uguale alla domanda n. ${prev + 1} di questo file.`)
      } else seenInFile.set(fp, idx)
      const ex = existingByFp.get(fp)
      if (ex) {
        const sameAnswer = ex.answer.trim().toLowerCase() === answer.toLowerCase()
        const action = c.duplicate?.questionId === ex.id ? c.duplicate.action : 'skip'
        c.duplicate = { questionId: ex.id, text: ex.text, sameAnswer, existingAnswer: ex.answer, action }
        add(
          'duplicate_existing',
          'warning',
          sameAnswer
            ? 'Questa domanda è già presente nel paniere con la stessa risposta.'
            : 'Questa domanda è già presente nel paniere con una risposta diversa.'
        )
        if (!orig.duplicate) c.include = action !== 'skip'
      } else c.duplicate = null
    }

    c.issues = issues
    const penalty = issues.reduce((sum, i) => sum + (PENALTY[i.code] ?? 0), 0)
    c.confidence = Math.max(0, Math.min(1, Math.round((1 - penalty) * 100) / 100))
    return c
  })
}

export function confidenceLevel(confidence: number): 'alta' | 'media' | 'bassa' {
  return confidence >= 0.8 ? 'alta' : confidence >= 0.5 ? 'media' : 'bassa'
}
