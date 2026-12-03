/**
 * Revisione rapida, una domanda alla volta:
 * - "Da rivedere": domande segnalate dalla verifica, da confermare, correggere o eliminare;
 * - "Senza risposta": domande senza risposta indicata, da completare a mano, con la proposta
 *   dell'AI (se c'è) o abbinando un file delle soluzioni.
 * Tutto si fa anche da tastiera.
 */
import { useEffect, useMemo, useState } from 'react'
import { optionLetter, type Question } from '../../../core/model'
import { OUTCOME_LABEL } from '../../../core/verification/types'
import { call, errorMessage } from '../api'
import { Icon, IconBadge } from '../components/icons'
import { ConfirmDialog, EmptyState, LoadState, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'
import { paniereWhere } from './panieri'

type Tab = 'review' | 'missing'

const REVIEW_NOTE = 'Controllata a mano nella revisione rapida.'

export function ReviewPage({ tab: initialTab, paniereId: initialPaniere }: { tab?: Tab; paniereId?: string }) {
  const nav = useNav()
  const toast = useToast()
  const [tab, setTab] = useState<Tab>(initialTab ?? 'review')
  const [paniereId, setPaniereId] = useState(initialPaniere ?? '')
  const panieri = useLoad(() => call('listAllPanieri'), [])
  const counts = useLoad(
    async () => ({
      review: (await call('listQuestions', { verificationState: 'review', paniereId: paniereId || undefined, limit: 1000 })).length,
      missing: (await call('listQuestions', { withoutAnswer: true, paniereId: paniereId || undefined, limit: 1000 })).length
    }),
    [paniereId]
  )
  const queue = useLoad(
    () =>
      call(
        'listQuestions',
        tab === 'review'
          ? { verificationState: 'review', paniereId: paniereId || undefined, limit: 1000 }
          : { withoutAnswer: true, paniereId: paniereId || undefined, limit: 1000 }
      ),
    [tab, paniereId]
  )
  const [index, setIndex] = useState(0)
  const [done, setDone] = useState<Set<string>>(new Set())
  useEffect(() => {
    setIndex(0)
    setDone(new Set())
  }, [tab, paniereId])

  const remaining = useMemo(() => (queue.data ?? []).filter((q) => !done.has(q.id)), [queue.data, done])
  const current = remaining.length ? remaining[Math.min(index, remaining.length - 1)] : undefined

  const finishOne = (id: string) => {
    setDone((d) => new Set(d).add(id))
    counts.reload()
  }
  const skip = () => setIndex((i) => (remaining.length ? (i + 1) % remaining.length : 0))

  const applySolutions = async () => {
    if (!paniereId) return
    try {
      const r = await call('paniereApplySolutions', paniereId)
      if (!r) return
      toast(
        r.answered
          ? `Risposte trovate per ${plural(r.answered, 'domanda', 'domande')} su ${r.missing}`
          : 'Nessuna domanda del paniere corrisponde al file delle soluzioni',
        r.answered ? 'success' : 'error'
      )
      queue.reload()
      counts.reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Revisione"
        subtitle="Una domanda alla volta: conferma, correggi o completa le risposte. Funziona anche da tastiera."
        icon="review"
        tone="teal"
        help="verifica"
        actions={
          tab === 'missing' ? (
            <button
              className="btn"
              disabled={!paniereId}
              title={paniereId ? 'Abbina un PDF o un testo con le soluzioni alle domande senza risposta di questo paniere' : 'Scegli prima un paniere'}
              onClick={() => void applySolutions()}
            >
              <Icon name="fileUp" />
              Abbina file delle soluzioni…
            </button>
          ) : undefined
        }
      />
      <div className="toolbar exams-toolbar">
        <div className="segmented" role="tablist" aria-label="Cosa rivedere">
          <button role="tab" aria-selected={tab === 'review'} className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}>
            <Icon name="flag" size={14} /> Da rivedere <span className="segmented-count">{counts.data?.review ?? '…'}</span>
          </button>
          <button role="tab" aria-selected={tab === 'missing'} className={tab === 'missing' ? 'active' : ''} onClick={() => setTab('missing')}>
            <Icon name="alert" size={14} /> Senza risposta <span className="segmented-count">{counts.data?.missing ?? '…'}</span>
          </button>
        </div>
        <select aria-label="Paniere" value={paniereId} onChange={(e) => setPaniereId(e.target.value)}>
          <option value="">Tutti i panieri</option>
          {panieri.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {[paniereWhere(p), p.name].filter(Boolean).join(' › ')}
            </option>
          ))}
        </select>
      </div>
      <LoadState state={queue}>
        {() =>
          !current ? (
            <EmptyState
              icon="checkAll"
              title={done.size ? 'Fatto, hai finito!' : tab === 'review' ? 'Nessuna domanda da rivedere' : 'Tutte le domande hanno una risposta'}
              text={
                done.size
                  ? `Hai sistemato ${plural(done.size, 'domanda', 'domande')}.`
                  : tab === 'review'
                    ? 'Le domande segnalate dalla verifica compaiono qui.'
                    : 'Le domande importate senza risposta compaiono qui, pronte da completare.'
              }
              action={
                <button className="btn btn-primary" onClick={() => nav({ page: 'quiz' })}>
                  <Icon name="play" />
                  Vai ai quiz
                </button>
              }
            />
          ) : (
            <ReviewCard
              key={current.id}
              id={current.id}
              tab={tab}
              position={done.size + 1}
              total={done.size + remaining.length}
              onDone={() => finishOne(current.id)}
              onSkip={skip}
            />
          )
        }
      </LoadState>
    </>
  )
}

function ReviewCard({
  id,
  tab,
  position,
  total,
  onDone,
  onSkip
}: {
  id: string
  tab: Tab
  position: number
  total: number
  onDone: () => void
  onSkip: () => void
}) {
  const nav = useNav()
  const toast = useToast()
  const data = useLoad(async () => ({ q: await call('getQuestion', id), v: await call('verificationForQuestion', id) }), [id])
  const [correct, setCorrect] = useState<Set<number>>(new Set())
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    const q = data.data?.q
    if (!q) return
    setCorrect(new Set(q.options.flatMap((o) => (o.isOriginalCorrect ? [o.position] : []))))
    setAnswer(q.originalAnswerText)
  }, [data.data])

  const save = async (q: Question, review: boolean) => {
    setBusy(true)
    try {
      const changed =
        q.kind === 'open'
          ? answer.trim() !== q.originalAnswerText.trim()
          : q.options.some((o) => o.isOriginalCorrect !== correct.has(o.position))
      if (changed) {
        if ((q.kind === 'multiple_choice' && correct.size === 0) || (q.kind === 'open' && !answer.trim())) {
          toast(q.kind === 'open' ? 'Scrivi la risposta.' : 'Scegli almeno un’opzione giusta.', 'error')
          return
        }
        await call('updateQuestion', q.id, {
          paniereId: q.paniereId,
          kind: q.kind,
          text: q.text,
          notes: q.notes,
          originalAnswerText: q.kind === 'open' ? answer : '',
          options: q.options.map((o) => ({ text: o.text, isOriginalCorrect: correct.has(o.position) }))
        })
      }
      if (review) {
        await call('verificationManualReview', q.id, {
          outcome: 'confirmed',
          explanation: changed ? 'Risposta corretta a mano nella revisione rapida.' : REVIEW_NOTE,
          sources: []
        })
      }
      toast(changed ? 'Risposta salvata' : 'Domanda confermata')
      onDone()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  // Tastiera: lettere per le opzioni, Invio per salvare/confermare, → per saltare, Canc per eliminare.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const q = data.data?.q
      if (!q || busy || document.querySelector('dialog[open]')) return
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
      if (e.key === 'Enter' && (!typing || e.ctrlKey)) {
        e.preventDefault()
        void save(q, tab === 'review')
      } else if (typing || e.ctrlKey || e.altKey || e.metaKey) {
        return
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        onSkip()
      } else if (e.key === 'Delete') {
        e.preventDefault()
        setConfirmDelete(true)
      } else if (q.kind === 'multiple_choice' && /^[a-z]$/i.test(e.key)) {
        const pos = e.key.toUpperCase().charCodeAt(0) - 65
        if (pos < q.options.length) {
          e.preventDefault()
          setCorrect((c) => {
            const n = new Set(c)
            if (n.has(pos)) n.delete(pos)
            else n.add(pos)
            return n
          })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <LoadState state={data}>
      {({ q, v }) => {
        const cur = v.current
        return (
          <section className="panel review-card" aria-label="Domanda da sistemare">
            <div className="review-head">
              <span className="pill pill-accent" title={`${position - 1} sistemate in questa sessione`}>
                {total - position + 1 === 1 ? 'Ultima rimasta' : `${total - position + 1} rimaste`}
              </span>
              <button className="link small" onClick={() => nav({ page: 'question', id: q.id })}>
                Apri il dettaglio
              </button>
            </div>
            <h2 className="review-question">{q.text}</h2>
            {q.kind === 'multiple_choice' ? (
              <ul className="review-options" role="group" aria-label="Opzioni: segna quelle giuste">
                {q.options.map((o) => (
                  <li key={o.id}>
                    <button
                      className={`review-option${correct.has(o.position) ? ' is-correct' : ''}`}
                      aria-pressed={correct.has(o.position)}
                      onClick={() =>
                        setCorrect((c) => {
                          const n = new Set(c)
                          if (n.has(o.position)) n.delete(o.position)
                          else n.add(o.position)
                          return n
                        })
                      }
                    >
                      <kbd>{optionLetter(o.position)}</kbd>
                      <span>{o.text}</span>
                      {correct.has(o.position) && <Icon name="ok" size={18} />}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="field">
                <label htmlFor="review-answer">Risposta</label>
                <textarea id="review-answer" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Scrivi la risposta giusta" />
              </div>
            )}
            {cur && (
              <div className="review-ai">
                <IconBadge name="ai" tone="violet" size={16} />
                <div className="min0">
                  <strong>
                    Verifica: {OUTCOME_LABEL[cur.outcome]}
                    {cur.provider ? ` · ${cur.provider}` : ''}
                  </strong>
                  {cur.explanation && <p className="small clamp-4">{cur.explanation}</p>}
                  {cur.suggestedAnswer && (
                    <p className="small">
                      <strong>Proposta:</strong> {cur.suggestedAnswer}{' '}
                      {q.kind === 'open' && (
                        <button className="link small" onClick={() => setAnswer(cur.suggestedAnswer)}>
                          Usa la proposta
                        </button>
                      )}
                    </p>
                  )}
                  {cur.suggestedAnswer && <p className="muted small">La proposta va controllata: non è una fonte.</p>}
                </div>
              </div>
            )}
            {!cur && tab === 'missing' && (
              <p className="muted small">
                <Icon name="info" size={13} /> Nessuna proposta dell’AI per questa domanda. Puoi chiederla dal dettaglio della domanda, se hai attivato
                l’AI.
              </p>
            )}
            <div className="review-actions">
              <button className="btn btn-primary" disabled={busy} onClick={() => void save(q, tab === 'review')}>
                <Icon name={tab === 'review' ? 'checkAll' : 'save'} />
                {tab === 'review' ? 'Conferma' : 'Salva risposta'} <kbd>Invio</kbd>
              </button>
              <button className="btn" disabled={busy} onClick={onSkip}>
                <Icon name="skip" />
                Salta <kbd>→</kbd>
              </button>
              <span className="spacer" />
              <button className="btn btn-danger-ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Icon name="trash" />
                Elimina <kbd>Canc</kbd>
              </button>
            </div>
            <p className="muted small">
              {q.kind === 'multiple_choice' ? 'Premi la lettera di un’opzione per segnarla giusta. ' : ''}
              {tab === 'review' ? 'Se cambi la risposta, viene salvata e segnata come controllata da te.' : ''}
            </p>
            <ConfirmDialog
              open={confirmDelete}
              title="Eliminare la domanda?"
              danger
              confirmLabel="Elimina"
              message={<p>La domanda viene tolta dal paniere. L’operazione non si può annullare.</p>}
              onCancel={() => setConfirmDelete(false)}
              onConfirm={async () => {
                await call('deleteQuestion', q.id)
                setConfirmDelete(false)
                toast('Domanda eliminata')
                onDone()
              }}
            />
          </section>
        )
      }}
    </LoadState>
  )
}
