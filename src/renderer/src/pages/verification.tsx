/**
 * Verifica: stato nella domanda, revisione manuale e pagina della coda.
 * La verifica resta sempre separata dalla risposta originale.
 */
import { useEffect, useState, type FormEvent } from 'react'
import type { Question } from '../../../core/model'
import {
  MODE_LABEL,
  OUTCOME_LABEL,
  OUTCOMES,
  SOURCE_KIND_LABEL,
  SOURCE_KINDS,
  STATE_LABEL,
  VERIFICATION_STATES,
  type Outcome,
  type QueueSummary,
  type SourceKind,
  type Verification,
  type VerificationState
} from '../../../core/verification/types'
import { call, errorMessage, fieldErrors } from '../api'
import { SourceSearchPanel } from './search'
import { ConfirmDialog, EmptyState, Field, LoadState, Modal, PageHeader, formatDateTime, plural, useLoad, useToast } from '../components/ui'
import { QuestionTable } from './questions'
import { estimateText } from './ai'
import type { AiStatus } from '../../../shared/api'
import { Icon, IconBadge, type IconName, type Tone } from '../components/icons'


export const STATE_CLASS: Record<VerificationState, string> = {
  none: 'tag-muted',
  pending: 'tag-neutral',
  processing: 'tag-neutral',
  verified: 'tag-ok',
  partial: 'tag-warn',
  review: 'tag-warn',
  unverifiable: 'tag-muted',
  temp_error: 'tag-error'
}

const STATE_HINT: Record<VerificationState, string> = {
  none: 'La domanda non è in coda di verifica.',
  pending: 'In coda: verrà verificata appena possibile.',
  processing: 'Verifica in corso.',
  verified: 'Esito motivato da evidenze o fonti.',
  partial: 'Esito incerto: le evidenze non bastano per una conclusione netta.',
  review: 'Ci sono elementi da controllare: serve una revisione.',
  unverifiable: 'Non è stato possibile confrontare la risposta con evidenze o fonti.',
  temp_error: 'Un problema temporaneo ha impedito la verifica: verrà ritentata.'
}

export const STATE_ICON: Record<VerificationState, IconName> = {
  none: 'minus',
  pending: 'clock',
  processing: 'loading',
  verified: 'ok',
  partial: 'alert',
  review: 'warn',
  unverifiable: 'help',
  temp_error: 'error'
}

const STATE_TONE: Record<VerificationState, Tone> = {
  none: 'muted',
  pending: 'accent',
  processing: 'accent',
  verified: 'success',
  partial: 'warn',
  review: 'warn',
  unverifiable: 'muted',
  temp_error: 'danger'
}

export function StateTag({ state }: { state: VerificationState }) {
  return (
    <span className={`tag ${STATE_CLASS[state]}`} title={STATE_HINT[state]}>
      <Icon name={STATE_ICON[state]} size={13} className={state === 'processing' ? 'spin' : undefined} />
      {STATE_LABEL[state]}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Riquadro nel dettaglio della domanda
// ---------------------------------------------------------------------------

export function VerificationPanel({ question }: { question: Question }) {
  const toast = useToast()
  const [tick, setTick] = useState(0)
  const view = useLoad(() => call('verificationForQuestion', question.id), [question.id, tick])
  const [reviewOpen, setReviewOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const busy = view.data?.state === 'pending' || view.data?.state === 'processing'

  // Aggiorna da solo finché la verifica è in coda o in corso.
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => setTick((n) => n + 1), 1500)
    return () => clearTimeout(t)
  }, [busy, view.data])

  const request = async () => {
    try {
      await call('verificationRequest', question.id)
      setTick((n) => n + 1)
      toast('Domanda messa in coda di verifica')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <section className="panel verification-panel" aria-labelledby="verifica-title">
      <div className="panel-head">
        <h2 id="verifica-title">Verifica</h2>
        {view.data && <StateTag state={view.data.state} />}
      </div>
      <LoadState state={view}>
        {(v) => (
          <>
            {v.stale && (
              <p className="banner banner-warn">La domanda è stata modificata dopo quest’ultima verifica.</p>
            )}
            {v.job?.lastError && (v.state === 'temp_error' || v.job.status === 'queued') && (
              <p className="banner banner-warn">
                Ultimo tentativo non riuscito: {v.job.lastError}.{' '}
                {v.job.status === 'queued' ? `Nuovo tentativo previsto alle ${formatDateTime(v.job.nextAttemptAt)}.` : ''}
              </p>
            )}
            {v.current ? <VerificationBody v={v.current} kind={question.kind} /> : <p className="muted">{STATE_HINT[v.state]}</p>}

            <div className="form-actions">
              <button className="btn" onClick={() => void request()} disabled={busy}><Icon name="retry" />
                {busy ? 'In coda…' : 'Verifica di nuovo'}
              </button>
              <button className="btn btn-primary" onClick={() => setReviewOpen(true)}><Icon name="review" />
                Revisione manuale
              </button>
              {v.history.length > 1 && (
                <button className="btn btn-ghost" onClick={() => setShowHistory((s) => !s)} aria-expanded={showHistory}><Icon name="history" />
                  {showHistory ? 'Nascondi lo storico' : `Storico (${v.history.length})`}
                </button>
              )}
            </div>
            {showHistory && (
              <ol className="history">
                {v.history.map((h) => (
                  <li key={h.id}>
                    <strong>{OUTCOME_LABEL[h.outcome]}</strong> · {STATE_LABEL[h.status]} · {MODE_LABEL[h.mode]} ·{' '}
                    <span className="muted">{formatDateTime(h.createdAt)}</span>
                    {h.explanation && <p className="muted small preserve">{h.explanation}</p>}
                  </li>
                ))}
              </ol>
            )}
            <ManualReviewModal
              open={reviewOpen}
              question={question}
              previous={v.current?.mode === 'manual' ? v.current : null}
              onClose={() => setReviewOpen(false)}
              onSaved={() => {
                setReviewOpen(false)
                setTick((n) => n + 1)
                toast('Revisione salvata')
              }}
            />
          </>
        )}
      </LoadState>
    </section>
  )
}

function VerificationBody({ v, kind }: { v: Verification; kind: Question['kind'] }) {
  return (
    <div className="verification-body">
      <p>
        Esito: <strong>{OUTCOME_LABEL[v.outcome]}</strong>
        {v.confidence !== null && <span className="muted"> · confidenza {Math.round(v.confidence * 100)}%</span>}
      </p>
      <p className="muted small">
        {MODE_LABEL[v.mode]}
        {v.mode !== 'none' && v.mode !== 'manual' ? ` · ${v.provider}${v.model ? ` (${v.model})` : ''}` : ''} ·{' '}
        {formatDateTime(v.createdAt)}
      </p>
      {v.timeSensitive && (
        <p className="banner banner-warn">
          L’esito dipende da contenuti che possono cambiare nel tempo (es. norme): vale alla data del{' '}
          {formatDateTime(v.createdAt)}.
        </p>
      )}
      {v.explanation && <p className="preserve">{v.explanation}</p>}
      {v.findings.length > 0 && (
        <ul className="findings">
          {v.findings.map((f, i) => (
            <li key={i}>{f.message}</li>
          ))}
        </ul>
      )}
      {v.suggestedAnswer && (
        <div className="suggested">
          <h3>Risposta suggerita dalla verifica</h3>
          <p className={kind === 'open' ? 'preserve' : undefined}>{v.suggestedAnswer}</p>
          <p className="muted small">Non sostituisce la risposta originale: se vuoi usarla, modifica la domanda.</p>
        </div>
      )}
      <div>
        <h3>Fonti</h3>
        {v.sources.length === 0 ? (
          <p className="muted small">Nessuna fonte registrata per questa verifica.</p>
        ) : (
          <ul className="sources">
            {v.sources.map((s, i) => (
              <li key={i}>
                <span className="tag tag-muted">{SOURCE_KIND_LABEL[s.kind]}</span> <strong>{s.title}</strong>
                {s.reference && <span className="muted"> · {s.reference}</span>}
                {s.excerpt && <blockquote className="preserve">{s.excerpt}</blockquote>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

interface SourceDraft {
  key: number
  kind: SourceKind
  title: string
  reference: string
  excerpt: string
}

function ManualReviewModal({
  open,
  question,
  previous,
  onClose,
  onSaved
}: {
  open: boolean
  question: Question
  previous: Verification | null
  onClose: () => void
  onSaved: () => void
}) {
  const [outcome, setOutcome] = useState<Outcome>('confirmed')
  const [explanation, setExplanation] = useState('')
  const [suggested, setSuggested] = useState('')
  const [timeSensitive, setTimeSensitive] = useState(false)
  const [sources, setSources] = useState<SourceDraft[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setOutcome(previous?.outcome ?? 'confirmed')
    setExplanation(previous?.explanation ?? '')
    setSuggested(previous?.suggestedAnswer ?? '')
    setTimeSensitive(previous?.timeSensitive ?? false)
    setSources((previous?.sources ?? []).map((s, i) => ({ ...s, key: i })))
    setErrors({})
    setError(null)
  }, [open, previous])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await call('verificationManualReview', question.id, {
        outcome,
        explanation,
        suggestedAnswer: suggested,
        timeSensitive,
        sources: sources.map(({ kind, title, reference, excerpt }) => ({ kind, title, reference, excerpt }))
      })
      onSaved()
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const setSource = (key: number, patch: Partial<SourceDraft>) =>
    setSources((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)))

  return (
    <Modal title="Revisione manuale" open={open} onClose={onClose} wide>
      <form onSubmit={submit} className="form">
        <p className="muted small">
          La revisione registra la tua valutazione nello storico delle verifiche. La risposta originale della domanda non
          viene modificata.
        </p>
        <Field label="Esito">
          {(p) => (
            <select {...p} value={outcome} onChange={(e) => setOutcome(e.target.value as Outcome)}>
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {OUTCOME_LABEL[o]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Spiegazione" error={errors.explanation} hint="Perché la risposta è corretta, errata o incerta.">
          {(p) => (
            <textarea
              {...p}
              rows={4}
              value={explanation}
              onChange={(e) => {
                setExplanation(e.target.value)
                setErrors({})
                setError(null)
              }}
            />
          )}
        </Field>
        <Field
          label="Risposta suggerita (facoltativa)"
          hint={question.kind === 'multiple_choice' ? 'Ad esempio la lettera dell’opzione che ritieni corretta.' : undefined}
        >
          {(p) => <textarea {...p} rows={2} value={suggested} onChange={(e) => setSuggested(e.target.value)} />}
        </Field>
        <label className="checkbox">
          <input type="checkbox" checked={timeSensitive} onChange={(e) => setTimeSensitive(e.target.checked)} />
          L’esito dipende da contenuti che possono cambiare (es. norme aggiornabili)
        </label>

        <fieldset className="sources-editor">
          <legend>Fonti</legend>
          {sources.length === 0 && <p className="muted small">Aggiungi le fonti che hai consultato: libro, dispensa, norma, pagina web…</p>}
          {sources.map((s, i) => (
            <div key={s.key} className="source-row">
              <select aria-label={`Tipo della fonte ${i + 1}`} value={s.kind} onChange={(e) => setSource(s.key, { kind: e.target.value as SourceKind })}>
                {SOURCE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {SOURCE_KIND_LABEL[k]}
                  </option>
                ))}
              </select>
              <input
                aria-label={`Titolo della fonte ${i + 1}`}
                placeholder="Titolo"
                value={s.title}
                onChange={(e) => setSource(s.key, { title: e.target.value })}
              />
              <input
                aria-label={`Riferimento della fonte ${i + 1}`}
                placeholder="Pagina, articolo, indirizzo…"
                value={s.reference}
                onChange={(e) => setSource(s.key, { reference: e.target.value })}
              />
              <button type="button" className="btn btn-small btn-ghost" onClick={() => setSources((l) => l.filter((x) => x.key !== s.key))}><Icon name="trash" />
                Rimuovi
              </button>
              <textarea
                aria-label={`Estratto della fonte ${i + 1}`}
                placeholder="Estratto (facoltativo)"
                rows={2}
                value={s.excerpt}
                onChange={(e) => setSource(s.key, { excerpt: e.target.value })}
              />
            </div>
          ))}
          <button
            type="button"
            className="btn btn-small btn-inline"
            onClick={() => setSources((l) => [...l, { key: Date.now(), kind: 'book', title: '', reference: '', excerpt: '' }])}
          ><Icon name="plus" />
            Aggiungi fonte
          </button>
          <SourceSearchPanel
            questionId={question.id}
            onAdd={(r) =>
              setSources((l) => [
                ...l,
                { key: Date.now() + Math.random(), kind: 'web', title: r.title.slice(0, 300), reference: r.url, excerpt: r.snippet.slice(0, 2000) }
              ])
            }
          />
        </fieldset>

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}><Icon name="close" />
            Annulla
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="save" />
            {busy ? 'Salvataggio…' : 'Salva revisione'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Pagina della coda
// ---------------------------------------------------------------------------

const SHOWN_STATES: VerificationState[] = ['review', 'partial', 'temp_error', 'unverifiable', 'verified', 'pending']

export function VerificationPage() {
  const toast = useToast()
  const [summary, setSummary] = useState<QueueSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [state, setState] = useState<VerificationState>('review')
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmResume, setConfirmResume] = useState(false)
  const [confirmAi, setConfirmAi] = useState(false)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    const load = () =>
      Promise.all([call('verificationSummary'), call('aiStatus')]).then(
        ([s, a]) => alive && (setSummary(s), setAi(a), setError(null)),
        (e) => alive && setError(errorMessage(e))
      )
    void load()
    const t = setInterval(load, 2000)
    return () => {
      alive = false
      clearInterval(t)
    }
  }, [tick])

  const list = useLoad(() => call('listQuestions', { verificationState: state, limit: 500 }), [state, summary?.byState[state]])

  const act = async (fn: () => Promise<QueueSummary>, message: string) => {
    try {
      setSummary(await fn())
      toast(message)
      setTick((n) => n + 1)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  if (error && !summary) {
    return (
      <div className="banner banner-error" role="alert">
        <p>{error}</p>
      </div>
    )
  }
  if (!summary) return <p className="muted">Caricamento…</p>

  const total = VERIFICATION_STATES.reduce((n, s) => n + summary.byState[s], 0)
  const active = summary.queued + summary.running
  // Riprendere una coda lunga con l'AI cloud attiva genera richieste a pagamento: si chiede conferma con la stima.
  const cloudBulk = !!ai?.cloudActive && summary.paused && summary.queued > (ai?.bulkThreshold ?? 0)

  return (
    <>
      <PageHeader title="Verifiche" subtitle="Stato della coda di verifica e domande da controllare." icon="verify" tone="success" help="verifica" />

      <section className="panel queue-panel" aria-label="Stato della coda">
        <div className="queue-status">
          <IconBadge
            name={summary.paused ? 'pause' : active > 0 ? 'loading' : 'ok'}
            tone={summary.paused ? 'warn' : active > 0 ? 'accent' : 'success'}
          />
          <div className="queue-text">
            <strong>
              {summary.paused
                ? 'Coda in pausa'
                : active > 0
                  ? `In lavorazione: ${plural(active, 'domanda', 'domande')}`
                  : 'Nessuna verifica in attesa'}
            </strong>
            <p className="muted small">
              {summary.activeVerifier
                ? `Modalità: ${summary.activeVerifier.mode === 'none' ? 'controlli locali, senza AI' : summary.activeVerifier.label === MODE_LABEL[summary.activeVerifier.mode] || summary.activeVerifier.label.startsWith('AI ') ? MODE_LABEL[summary.activeVerifier.mode] : `${MODE_LABEL[summary.activeVerifier.mode]} (${summary.activeVerifier.label})`}.`
                : 'Nessun verificatore disponibile.'}{' '}
              {summary.activeVerifier?.mode === 'none' &&
                (ai && ai.mode !== 'off' && (ai.localUnavailableReason || ai.cloudUnavailableReason)
                  ? `AI non disponibile ora: ${[ai.mode !== 'cloud' && ai.localUnavailableReason, ai.mode !== 'local' && ai.cloudUnavailableReason].filter(Boolean).join('; ')}.`
                  : 'Senza AI le risposte non vengono confrontate con fonti: i controlli locali segnalano solo le domande da rivedere. Puoi configurare un provider AI nelle Impostazioni.')}
              {(summary.activeVerifier?.mode === 'cloud' || summary.activeVerifier?.mode === 'local') &&
                'Il modello valuta la risposta con le proprie conoscenze, senza fonti: controlla sempre gli esiti sul materiale del corso.'}
            </p>
          </div>
          <div className="actions">
            <button
              className="btn"
              onClick={() =>
                cloudBulk
                  ? setConfirmResume(true)
                  : void act(() => call('verificationSetPaused', !summary.paused), summary.paused ? 'Coda ripresa' : 'Coda in pausa')
              }
            ><Icon name={summary.paused ? 'play' : 'pause'} />
              {summary.paused ? 'Riprendi la coda' : 'Metti in pausa'}
            </button>
            {summary.queued > 0 && (
              <button className="btn btn-danger-ghost" onClick={() => setConfirmCancel(true)}><Icon name="close" />
                Annulla quelle in attesa
              </button>
            )}
            {(ai?.cloudActive || ai?.localActive) && ai.pendingForAi > 0 && ai.pendingToday > 0 && (
              <button className="btn btn-primary" onClick={() => setConfirmAi(true)}><Icon name="ai" />
                Verifica con AI ({ai.pendingForAi})
              </button>
            )}
            {summary.failed > 0 && (
              <button className="btn" onClick={() => void act(() => call('verificationRetryFailed'), 'Nuovo tentativo avviato')}><Icon name="retry" />
                Riprova gli errori ({summary.failed})
              </button>
            )}
          </div>
        </div>
        {cloudBulk && ai && (
          <p className="banner banner-info">
            La coda è in pausa perché {plural(summary.queued, 'domanda attende', 'domande attendono')} l’AI cloud. Riprendendo:{' '}
            {estimateText(ai.queuedEstimate)} Limite giornaliero: ne restano {ai.today.remaining}.
          </p>
        )}
      </section>

      {total === 0 ? (
        <EmptyState title="Nessuna domanda" text="Quando aggiungi o importi domande, entrano qui in automatico." />
      ) : (
        <>
          <dl className="stats stats-compact">
            {SHOWN_STATES.map((s) => (
              <div key={s} className={`stat stat-button${state === s ? ' stat-active' : ''}`}>
                <dt>{STATE_LABEL[s]}</dt>
                <dd>
                  <button className="link" onClick={() => setState(s)} aria-pressed={state === s}>
                    {summary.byState[s] + (s === 'pending' ? summary.byState.processing : 0)}
                  </button>
                </dd>
                <IconBadge name={STATE_ICON[s]} tone={STATE_TONE[s]} />
              </div>
            ))}
          </dl>
          <h2 className="section-title">{STATE_LABEL[state]}</h2>
          {summary.byState[state] + (state === 'pending' ? summary.byState.processing : 0) > 0 && (
            <p className="muted small">{STATE_HINT[state]}</p>
          )}
          <LoadState state={list}>
            {(items) =>
              items.length === 0 ? (
                <p className="muted">Nessuna domanda in questo stato.</p>
              ) : (
                <QuestionTable items={items} showPath />
              )
            }
          </LoadState>
        </>
      )}

      <ConfirmDialog
        open={confirmCancel}
        title="Annullare le verifiche in attesa?"
        confirmLabel="Annulla le verifiche"
        danger
        message={
          <p>
            {plural(summary.queued, 'domanda in attesa uscirà', 'domande in attesa usciranno')} dalla coda. Le domande e le
            verifiche già fatte restano. Puoi rimetterle in coda dal dettaglio di ogni domanda.
          </p>
        }
        onCancel={() => setConfirmCancel(false)}
        onConfirm={async () => {
          setConfirmCancel(false)
          await act(() => call('verificationCancelQueued'), 'Verifiche in attesa annullate')
        }}
      />
      {ai && (
        <>
          <ConfirmDialog
            open={confirmResume}
            title="Riprendere la coda con l’AI cloud?"
            confirmLabel="Riprendi e invia"
            message={
              <p>
                {estimateText(ai.queuedEstimate)} Oggi restano {ai.today.remaining} richieste disponibili: oltre il limite si usano i
                controlli locali o la coda attende, secondo le impostazioni.
              </p>
            }
            onCancel={() => setConfirmResume(false)}
            onConfirm={async () => {
              setConfirmResume(false)
              await act(() => call('verificationSetPaused', false), 'Coda ripresa')
            }}
          />
          <ConfirmDialog
            open={confirmAi}
            title="Verificare con l’AI le domande non ancora valutate?"
            confirmLabel="Avvia la verifica AI"
            message={
              <>
                <p>
                  {plural(ai.pendingForAi, 'domanda non è ancora stata valutata', 'domande non sono ancora state valutate')} dall’AI
                  o da te. Le revisioni manuali non vengono toccate.
                </p>
                {ai.pendingToday < ai.pendingForAi && (
                  <p>
                    Per il limite giornaliero oggi ne verranno inviate al massimo {ai.pendingToday}; le altre restano da verificare
                    e potrai avviarle domani o alzando il limite nelle Impostazioni.
                  </p>
                )}
                <p>{estimateText(ai.pendingEstimate, ai.localActive)}</p>
              </>
            }
            onCancel={() => setConfirmAi(false)}
            onConfirm={async () => {
              setConfirmAi(false)
              try {
                const n = await call('aiVerifyPending')
                toast(`${plural(n, 'domanda accodata', 'domande accodate')} per la verifica AI`)
                setTick((x) => x + 1)
              } catch (e) {
                toast(errorMessage(e), 'error')
              }
            }}
          />
        </>
      )}
    </>
  )
}
