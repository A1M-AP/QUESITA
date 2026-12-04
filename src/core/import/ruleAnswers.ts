/**
 * Domande già importate la cui risposta è stata assegnata dalla regola del documento
 * ("la risposta A è sempre quella esatta"). Servono per togliere quelle risposte quando la regola
 * non andava applicata. Alla conferma dell'importazione ogni domanda così riceve la segnalazione
 * "answer_from_rule" con l'opzione assegnata: si propongono solo quelle che hanno ancora quella risposta.
 */
import type { ImportFlag } from '../verification/types'

export const RULE_FLAG = 'answer_from_rule'

export interface RuleQuestion {
  id: string
  kind: 'multiple_choice' | 'open'
  options: Array<{ isOriginalCorrect: boolean }>
}

export function questionsWithRuleAnswer(questions: RuleQuestion[], flagsOf: (questionId: string) => ImportFlag[]): string[] {
  const out: string[] = []
  for (const q of questions) {
    if (q.kind !== 'multiple_choice') continue
    const idx = flagsOf(q.id).find((f) => f.code === RULE_FLAG)?.option
    if (typeof idx !== 'number') continue
    const correct = q.options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : []))
    // Se la risposta è stata cambiata a mano, resta com'è.
    if (correct.length === 1 && correct[0] === idx) out.push(q.id)
  }
  return out
}
