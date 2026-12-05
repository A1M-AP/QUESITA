/**
 * Lavoro in background "Trova le risposte con l'AI": per le domande di un paniere senza risposta cerca sul web
 * (servizi attivati in Ricerca fonti) e chiede all'AI la risposta, che viene salvata come "trovata dall'AI".
 * Una domanda alla volta, con avanzamento e annullamento. Parte solo dopo la conferma dell'utente.
 */
import {
  ANSWER_FLAG,
  ANSWER_SYSTEM,
  answerFlagMessage,
  answerQuery,
  answerUserMessage,
  lacksAnswer,
  MAX_AI_ANSWERS,
  parseFoundAnswer
} from '../core/ai/answerFinder'
import { UserFacingError } from '../core/errors'
import type { Question } from '../core/model'
import type { SearchResult } from '../core/search/service'
import type { AiAnswersStatus } from '../shared/api'

export interface AiAnswersDeps {
  questions: (paniereId: string) => Question[]
  save: (q: Question, answer: { correct: number[]; text: string }) => void
  addFlag: (questionId: string, flag: { code: string; message: string; option?: number }) => void
  search: (query: string) => Promise<{ results: SearchResult[]; errors: string[] }>
  chat: (system: string, user: string, signal: AbortSignal) => Promise<{ text: string; scope: 'cloud' | 'local'; provider: string } | null>
  onSaved: (ids: string[]) => void
  log: { info(m: string): void; error(m: string, e?: unknown): void }
  /** Pausa fra le domande e attesa dopo un "troppe richieste" (modificabili nei test). */
  pauseMs?: number
  slowDownMs?: number
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => (clearTimeout(t), resolve()), { once: true })
  })

const idle = (): AiAnswersStatus => ({
  running: false,
  paniereId: null,
  total: 0,
  done: 0,
  found: 0,
  skipped: 0,
  cancelled: false,
  message: '',
  provider: '',
  results: []
})

export function createAiAnswers(deps: AiAnswersDeps) {
  let status = idle()
  let controller: AbortController | null = null

  const pending = (paniereId: string) => deps.questions(paniereId).filter(lacksAnswer)

  async function run(paniereId: string, todo: Question[], signal: AbortSignal) {
    const saved: string[] = []
    for (const q of todo) {
      if (signal.aborted) break
      try {
        let results: SearchResult[] = []
        try {
          let found: Awaited<ReturnType<AiAnswersDeps['search']>>
          try {
            found = await deps.search(answerQuery(q))
          } catch (e) {
            // Il servizio chiede di rallentare: si aspetta mezzo minuto e si riprova una volta.
            if (!(e instanceof UserFacingError) || !/Limite di ricerche del servizio/.test(e.message)) throw e
            status.message = 'Il servizio di ricerca chiede di rallentare: nuovo tentativo fra 30 secondi…'
            await wait(deps.slowDownMs ?? 30_000, signal)
            if (signal.aborted) break
            status.message = ''
            found = await deps.search(answerQuery(q))
          }
          // Tutti i servizi hanno dato errore: senza ricerca non si va avanti.
          if (found.results.length === 0 && found.errors.length > 0) {
            status.message = `La ricerca sul web non funziona: ${found.errors.join('; ')}`
            break
          }
          results = found.results.slice(0, 8)
        } catch (e) {
          // Limite giornaliero, offline, nessun servizio: inutile continuare.
          if (e instanceof UserFacingError) {
            status.message = e.message
            break
          }
          throw e
        }
        if (signal.aborted) break
        const res = await deps.chat(ANSWER_SYSTEM, answerUserMessage(q, results), AbortSignal.any([signal, AbortSignal.timeout(180_000)]))
        if (res === null) {
          status.message = 'Nessuna AI disponibile: attiva un’AI cloud o scegli un modello in Impostazioni › AI › AI integrata.'
          break
        }
        status.provider = res.provider
        const found = parseFoundAnswer(res.text, q, results)
        // La domanda potrebbe essere stata completata nel frattempo: si salva solo se è ancora senza risposta.
        const fresh = deps.questions(paniereId).find((x) => x.id === q.id)
        if (!found || !fresh || !lacksAnswer(fresh)) {
          status.skipped++
        } else {
          deps.save(fresh, found)
          deps.addFlag(fresh.id, {
            code: ANSWER_FLAG,
            message: answerFlagMessage(found),
            ...(found.correct.length === 1 ? { option: found.correct[0] } : {})
          })
          saved.push(fresh.id)
          status.found++
          status.results.push({
            questionId: fresh.id,
            text: fresh.text.slice(0, 300),
            answer:
              found.text ||
              found.correct
                .map((i) => `${String.fromCharCode(65 + i)}) ${fresh.options[i]!.text}`)
                .join(' · ')
                .slice(0, 400),
            confidence: found.confidence,
            sources: found.sources.map((s) => ({ title: s.title, url: s.url }))
          })
        }
      } catch (e) {
        if (signal.aborted) break
        deps.log.error('Risposte con l’AI: domanda non riuscita', e)
        status.skipped++
      }
      status.done++
      // Una breve pausa fra le domande, per non superare i limiti del servizio di ricerca.
      if (status.done < todo.length) await wait(deps.pauseMs ?? 1500, signal)
    }
    if (saved.length) deps.onSaved(saved)
    deps.log.info(`Risposte con l’AI: ${status.found} trovate, ${status.skipped} senza risposta sicura, ${status.done} di ${status.total}`)
  }

  return {
    /** Domande senza risposta nel paniere e quante ne elabora un avvio. */
    info(paniereId: string) {
      const n = pending(paniereId).length
      return { missing: n, perRun: Math.min(n, MAX_AI_ANSWERS) }
    },
    status: (): AiAnswersStatus => ({ ...status, results: [...status.results] }),
    start(paniereId: string): AiAnswersStatus {
      if (status.running) throw new UserFacingError('Una ricerca delle risposte è già in corso.', 'conflict')
      const todo = pending(paniereId).slice(0, MAX_AI_ANSWERS)
      if (todo.length === 0) throw new UserFacingError('In questo paniere tutte le domande hanno già una risposta.', 'validation')
      controller = new AbortController()
      status = { ...idle(), running: true, paniereId, total: todo.length }
      const signal = controller.signal
      void run(paniereId, todo, signal)
        .catch((e) => {
          deps.log.error('Risposte con l’AI: lavoro interrotto', e)
          status.message ||= 'Si è verificato un errore: riprova.'
        })
        .finally(() => {
          status.running = false
          status.cancelled = signal.aborted
          controller = null
        })
      return this.status()
    },
    cancel() {
      controller?.abort()
    }
  }
}

export type AiAnswers = ReturnType<typeof createAiAnswers>
