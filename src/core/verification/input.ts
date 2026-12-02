/**
 * Costruzione dell'input di verifica e della sua impronta.
 * L'impronta cambia solo se cambia ciò che la verifica valuta (tipo, testo, opzioni, risposta).
 */
import { createHash } from 'node:crypto'
import { optionLetter, type Question } from '../model'
import type { ImportFlag, VerificationInput } from './types'

export function originalAnswerOf(q: Pick<Question, 'kind' | 'options' | 'originalAnswerText'>): string {
  if (q.kind === 'open') return q.originalAnswerText.trim()
  return q.options
    .filter((o) => o.isOriginalCorrect)
    .map((o) => optionLetter(o.position))
    .join(', ')
}

export function toVerificationInput(q: Question, importFlags: ImportFlag[]): VerificationInput {
  return {
    questionId: q.id,
    kind: q.kind,
    text: q.text,
    options: q.options.map((o) => ({ letter: optionLetter(o.position), text: o.text, isOriginalCorrect: o.isOriginalCorrect })),
    originalAnswer: originalAnswerOf(q),
    importFlags
  }
}

export function inputHash(input: VerificationInput): string {
  const canonical = JSON.stringify({
    v: 1,
    kind: input.kind,
    text: input.text.trim(),
    options: input.options.map((o) => [o.text.trim(), o.isOriginalCorrect]),
    answer: input.originalAnswer,
    flags: input.importFlags.map((f) => f.code).sort()
  })
  return createHash('sha256').update(canonical).digest('hex')
}
