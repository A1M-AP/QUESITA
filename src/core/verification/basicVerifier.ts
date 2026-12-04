/**
 * Verificatore senza AI: controlli locali sulla struttura e sulle segnalazioni del documento.
 * Non confronta la risposta con fonti esterne, quindi non può mai dichiararla verificata:
 * serve a mettere in evidenza le domande da rivedere e a dire chiaramente cosa manca.
 */
import type { Finding, Verifier, VerificationInput, VerifierOutput } from './types'

export const BASIC_VERIFIER_ID = 'controlli-locali'

const FLAG_FINDINGS: Record<string, string> = {
  flagged_in_source: 'Il documento di origine segnala la risposta come incerta o da verificare.',
  answer_conflict: 'Durante l’importazione il documento indicava risposte diverse per questa domanda.',
  solution_mismatch: 'Il file delle soluzioni non coincideva con le opzioni del paniere.',
  key_ambiguous: 'La chiave delle risposte del documento era ambigua.',
  answer_text_unmatched: 'La risposta indicata non corrispondeva a nessuna opzione.',
  estimated_split: 'Il confine tra domanda e risposta è stato stimato durante l’importazione.',
  answer_from_ai: 'La risposta è stata trovata dall’AI con una ricerca sul web, non viene dal materiale del corso: controllala.'
}

export function basicCheck(input: VerificationInput): VerifierOutput {
  const findings: Finding[] = []
  if (!input.originalAnswer) {
    findings.push({ code: 'no_answer', message: 'La fonte non indica una risposta: non c’è nulla da confrontare.' })
  }
  if (input.kind === 'multiple_choice') {
    const marked = input.options.filter((o) => o.isOriginalCorrect).length
    if (marked > 1) findings.push({ code: 'multiple_marked', message: 'Sono indicate più opzioni corrette: controlla che sia voluto.' })
    const texts = input.options.map((o) => o.text.trim().toLowerCase())
    if (new Set(texts).size !== texts.length) findings.push({ code: 'duplicate_options', message: 'Alcune opzioni hanno lo stesso testo.' })
  }
  for (const f of input.importFlags) {
    const message = FLAG_FINDINGS[f.code]
    if (message && !findings.some((x) => x.code === f.code)) findings.push({ code: f.code, message })
  }

  const needsReview = findings.length > 0
  const ambiguous = findings.some((f) => ['flagged_in_source', 'answer_conflict', 'key_ambiguous', 'multiple_marked'].includes(f.code))
  return {
    status: needsReview ? 'review' : 'unverifiable',
    outcome: ambiguous ? 'ambiguous' : 'unverifiable',
    confidence: null,
    explanation: needsReview
      ? 'I controlli locali hanno trovato elementi da rivedere (elencati sotto). Nessun provider di verifica è configurato, quindi la risposta non è stata confrontata con evidenze o fonti: puoi rivederla manualmente.'
      : 'Nessun provider di verifica è configurato: la risposta fornita non è stata confrontata con evidenze o fonti. I controlli locali non hanno trovato problemi strutturali. Puoi rivederla manualmente.',
    suggestedAnswer: '',
    findings,
    timeSensitive: false,
    sources: [],
    model: ''
  }
}

export const basicVerifier: Verifier = {
  id: BASIC_VERIFIER_ID,
  label: 'Controlli locali senza AI',
  mode: 'none',
  availability: () => ({ available: true }),
  verify: async (input) => basicCheck(input)
}
