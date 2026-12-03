/**
 * Domande già importate la cui risposta è stata assegnata dalla regola del documento
 * ("la risposta A è sempre quella esatta"). Servono per togliere quelle risposte quando la regola
 * non andava applicata. Si riconoscono confrontando ogni domanda con la bozza della sua importazione:
 * solo le domande che lì avevano la risposta dalla regola, e che hanno ancora quella risposta.
 */
import { fingerprint } from './normalize'
import type { ImportDraft } from './service'

export interface RuleQuestion {
  id: string
  kind: 'multiple_choice' | 'open'
  text: string
  options: Array<{ isOriginalCorrect: boolean }>
  importInfo: { batchId: string | null } | null
}

export function questionsWithRuleAnswer(questions: RuleQuestion[], getDraft: (batchId: string) => ImportDraft | null): string[] {
  const byBatch = new Map<string, Map<string, number>>()
  const ruleOf = (batchId: string) => {
    let m = byBatch.get(batchId)
    if (!m) {
      m = new Map()
      for (const c of getDraft(batchId)?.candidates ?? []) {
        if (c.answerSource !== 'document_rule') continue
        const idx = c.options.findIndex((o) => o.isOriginalCorrect)
        if (idx >= 0) m.set(fingerprint(c.text), idx)
      }
      byBatch.set(batchId, m)
    }
    return m
  }
  const out: string[] = []
  for (const q of questions) {
    const batch = q.importInfo?.batchId
    if (q.kind !== 'multiple_choice' || !batch) continue
    const idx = ruleOf(batch).get(fingerprint(q.text))
    if (idx === undefined) continue
    const correct = q.options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : []))
    // Se la risposta è stata cambiata a mano, resta com'è.
    if (correct.length === 1 && correct[0] === idx) out.push(q.id)
  }
  return out
}
