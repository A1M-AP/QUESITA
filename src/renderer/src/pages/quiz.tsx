/**
 * Quiz e ripasso: avvio di una sessione, risposta domanda per domanda, risultati e progressi.
 * La correzione usa la risposta originale della fonte; gli avvisi della verifica restano visibili.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  QUIZ_KIND_LABEL,
  QUIZ_SOURCE_LABEL,
  QUIZ_SOURCES,
  type NewQuizInput,
  type QuizAnswerInput,
  type QuizItemView,
  type QuizSource,
  type QuizView,
  quizScore
} from '../../../core/quiz/types'
import { STATE_LABEL } from '../../../core/verification/types'
import { call, errorMessage } from '../api'
import { ConfirmDialog, EmptyState, LoadState, Modal, PageHeader, Section, formatDateTime, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'
import { Icon, IconBadge } from '../components/icons'
import { PersonalNote } from '../components/note'

const FS_KEY = 'quesita.examFullscreen'
/** Simulazione aperta a schermo intero: alla fine si esce automaticamente. */
function rememberFullscreen(sessionId: string) {
  try {
    sessionStorage.setItem(FS_KEY, sessionId)
  } catch {
    // Solo comodità.
  }
}
function takeFullscreen(sessionId: string): boolean {
  try {
    return sessionStorage.getItem(FS_KEY) === sessionId
  } catch {
    return false
  }
}
function forgetFullscreen() {
  try {
    sessionStorage.removeItem(FS_KEY)
  } catch {
    // Solo comodità.
  }
}

const pct = (n: number, d: number) => (d === 0 ? '—' : n > 0 && n / d < 0.01 ? '<1%' : `${Math.round((n / d) * 100)}%`)

function NewSessionForm({ onCreated, preset }: { onCreated: (v: QuizView) => void; preset?: Partial<NewQuizInput> }) {
  const toast = useToast()
  const progress = useLoad(() => call('quizProgress'), [])
  const [form, setForm] = useState<
    Required<Pick<NewQuizInput, 'kind' | 'source' | 'count' | 'feedback' | 'keyword' | 'timeLimitMinutes'>> & {
      paniereIds: string[]
      kinds: Array<'multiple_choice' | 'open'>
    }
  >({
    kind: 'practice',
    source: 'all',
    count: 20,
    feedback: 'immediate',
    keyword: '',
    timeLimitMinutes: 0,
    paniereIds: [],
    kinds: ['multiple_choice', 'open'],
    ...(preset as object)
  })
  const [flashcards, setFlashcards] = useState(preset?.flashcards === true)
  const [fullscreen, setFullscreen] = useState(true)
  const [useScoring, setUseScoring] = useState(false)
  const [scoring, setScoring] = useState({ correct: 1, wrong: 0, blank: 0 })
  const [kw, setKw] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setKw(form.keyword.trim()), 300)
    return () => clearTimeout(t)
  }, [form.keyword])
  const counts = useLoad(() => call('quizSourceCounts', form.paniereIds, kw), [form.paniereIds.join(','), kw])
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const v = await call('quizCreate', {
        ...form,
        kind: flashcards ? 'review' : form.kind,
        flashcards,
        keyword: form.keyword.trim(),
        scoring: form.kind === 'exam' && !flashcards && useScoring ? scoring : undefined
      })
      if (form.kind === 'exam' && !flashcards && fullscreen) {
        rememberFullscreen(v.session.id)
        await call('setFullScreen', true).catch(() => false)
      }
      onCreated(v)
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <LoadState state={progress}>
      {(p) =>
        p.eligible === 0 ? (
          <EmptyState
            title="Nessuna domanda per i quiz"
            text="I quiz usano le domande con la risposta indicata dalla fonte. Aggiungi o importa domande con risposta per iniziare."
          />
        ) : (
          <form className="quiz-form" onSubmit={submit}>
            <fieldset className="kind-switch">
              <legend>Tipo di sessione</legend>
              {(['practice', 'flashcards', 'exam'] as const).map((k) => {
                const on = k === 'flashcards' ? flashcards : !flashcards && form.kind === k
                return (
                  <label key={k} className={`chip${on ? ' chip-active' : ''}`}>
                    <input
                      type="radio"
                      name="quiz-kind"
                      checked={on}
                      onChange={() => {
                        setFlashcards(k === 'flashcards')
                        if (k !== 'flashcards') set({ kind: k, feedback: k === 'exam' ? 'end' : 'immediate' })
                        else set({ kind: 'practice', feedback: 'immediate' })
                      }}
                    />
                    {k === 'flashcards' ? 'Flashcard' : QUIZ_KIND_LABEL[k]}
                  </label>
                )
              })}
            </fieldset>
            <p className="muted small">
              {flashcards
                ? 'Flashcard: leggi la domanda, pensa alla risposta, gira la carta e dì se la sapevi. Le carte che non sai tornano presto nel ripasso di oggi.'
                : form.kind === 'exam'
                  ? 'Simulazione d’esame: domande e risposte in ordine casuale, nessun aiuto e risultati solo alla fine. Puoi impostare tempo e punteggio.'
                  : 'Esercitazione: puoi scegliere se vedere la correzione subito o alla fine.'}
            </p>

            <div className="field-row">
              <div className="field">
                <label htmlFor="quiz-source">Domande</label>
                <select id="quiz-source" value={form.source} onChange={(e) => set({ source: e.target.value as QuizSource })}>
                  {QUIZ_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {QUIZ_SOURCE_LABEL[s]}
                      {counts.data ? ` (${counts.data[s]})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="quiz-count">Numero di domande</label>
                <input id="quiz-count" type="number" min={1} max={200} value={form.count} onChange={(e) => set({ count: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })} />
              </div>
              <div className="field">
                <label htmlFor="quiz-time">Tempo (minuti)</label>
                <input
                  id="quiz-time"
                  type="number"
                  min={0}
                  max={600}
                  value={form.timeLimitMinutes}
                  onChange={(e) => set({ timeLimitMinutes: Math.max(0, Math.min(600, Math.round(Number(e.target.value) || 0))) })}
                  aria-describedby="quiz-time-hint"
                />
                <span id="quiz-time-hint" className="muted small">
                  0 = nessun limite
                </span>
              </div>
              {form.kind !== 'exam' && !flashcards && (
                <div className="field">
                  <label htmlFor="quiz-feedback">Correzione</label>
                  <select id="quiz-feedback" value={form.feedback} onChange={(e) => set({ feedback: e.target.value as 'immediate' | 'end' })}>
                    <option value="immediate">Subito dopo ogni risposta</option>
                    <option value="end">Alla fine della sessione</option>
                  </select>
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="quiz-keyword">Parole chiave (facoltative)</label>
              <input
                id="quiz-keyword"
                type="search"
                placeholder="Solo le domande che contengono queste parole"
                value={form.keyword}
                maxLength={200}
                onChange={(e) => set({ keyword: e.target.value })}
              />
            </div>

            {form.kind === 'exam' && !flashcards && (
              <label className="check">
                <input type="checkbox" checked={fullscreen} onChange={(e) => setFullscreen(e.target.checked)} /> A schermo intero, come in aula (Esc o F11 per uscire)
              </label>
            )}
            {form.kind === 'exam' && !flashcards && (
              <fieldset className="scoring">
                <legend>
                  <label className="check">
                    <input type="checkbox" checked={useScoring} onChange={(e) => setUseScoring(e.target.checked)} /> Calcola un punteggio
                  </label>
                </legend>
                {useScoring && (
                  <div className="scoring-row">
                    {(
                      [
                        ['correct', 'Risposta giusta'],
                        ['wrong', 'Risposta sbagliata'],
                        ['blank', 'Non data']
                      ] as const
                    ).map(([k, label]) => (
                      <div key={k} className="field">
                        <label htmlFor={`score-${k}`}>{label}</label>
                        <input
                          id={`score-${k}`}
                          type="number"
                          step={0.05}
                          min={-100}
                          max={100}
                          value={scoring[k]}
                          onChange={(e) => setScoring((x) => ({ ...x, [k]: Number(e.target.value) || 0 }))}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>
            )}

            <fieldset className="kind-switch">
              <legend>Tipi di domanda</legend>
              {(
                [
                  ['multiple_choice', 'Scelta multipla'],
                  ['open', 'Aperte (autovalutazione)']
                ] as const
              ).map(([k, label]) => (
                <label key={k} className={`chip${form.kinds.includes(k) ? ' chip-active' : ''}`}>
                  <input
                    type="checkbox"
                    checked={form.kinds.includes(k)}
                    onChange={(e) => set({ kinds: e.target.checked ? [...form.kinds, k] : form.kinds.filter((x) => x !== k) })}
                  />
                  {label}
                </label>
              ))}
            </fieldset>

            <fieldset className="paniere-pick">
              <legend>Panieri {form.paniereIds.length === 0 && <span className="muted small">(tutti)</span>}</legend>
              {p.byPaniere.map((b) => (
                <label key={b.paniereId} className="check">
                  <input
                    type="checkbox"
                    checked={form.paniereIds.includes(b.paniereId)}
                    onChange={(e) =>
                      set({ paniereIds: e.target.checked ? [...form.paniereIds, b.paniereId] : form.paniereIds.filter((x) => x !== b.paniereId) })
                    }
                  />{' '}
                  {b.subjectName ? `${b.subjectName} › ` : ''}
                  {b.paniereName} <span className="muted small">({plural(b.eligible, 'domanda', 'domande')})</span>
                </label>
              ))}
            </fieldset>

            <div className="actions">
              <button className="btn btn-primary" disabled={busy || form.kinds.length === 0}><Icon name="play" />
                {busy ? 'Preparazione…' : flashcards ? 'Inizia con le flashcard' : 'Inizia'}
              </button>
            </div>
          </form>
        )
      }
    </LoadState>
  )
}

export function QuizHomePage({ flashcards }: { flashcards?: boolean } = {}) {
  const nav = useNav()
  const toast = useToast()
  const progress = useLoad(() => call('quizProgress'), [])
  const sessions = useLoad(() => call('quizList', 30), [])
  const counts = useLoad(() => call('quizSourceCounts', []), [])
  const [resetFor, setResetFor] = useState<{ paniereIds: string[]; label: string } | null>(null)
  const open = (v: QuizView) => nav({ page: 'quiz-session', id: v.session.id })
  const quick = async (source: QuizSource) => {
    try {
      open(await call('quizCreate', { kind: 'review', source, count: 20, feedback: 'immediate' }))
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <PageHeader title="Quiz e ripasso" subtitle="Esercitati sulle risposte salvate. Funziona anche offline." icon="quiz" tone="violet" help="quiz" />
      <LoadState state={progress}>
        {(p) => (
          <dl className="stats" aria-label="Progressi">
            <div className="stat">
              <dt>Domande per i quiz</dt>
              <dd>{p.eligible}</dd>
              <IconBadge name="quiz" tone="violet" />
            </div>
            <div className="stat">
              <dt>Affrontate</dt>
              <dd>
                {p.seen} <span className="muted small">({pct(p.seen, p.eligible)})</span>
              </dd>
              <IconBadge name="eye" tone="accent" />
            </div>
            <div className="stat">
              <dt>Giuste l’ultima volta</dt>
              <dd>
                {p.lastCorrect} <span className="muted small">({pct(p.lastCorrect, p.seen)})</span>
              </dd>
              <IconBadge name="ok" tone="success" />
            </div>
            <div className="stat">
              <dt>Da ripassare</dt>
              <dd>{p.lastWrong}</dd>
              <IconBadge name="repeat" tone="warn" />
            </div>
            <div className="stat">
              <dt>Sessioni</dt>
              <dd>{p.sessions}</dd>
              <IconBadge name="history" tone="teal" />
            </div>
          </dl>
        )}
      </LoadState>

      <LoadState state={counts}>
        {(c) =>
          c.all > 0 && (
            <div className="actions quick-actions">
              <button className="btn btn-primary" disabled={c.due === 0} onClick={() => void quick('due')} title="Ripetizione spaziata: le domande che è ora di ripassare">
                <Icon name="zap" />
                Ripasso di oggi ({c.due})
              </button>
              <button
                className="btn"
                disabled={c.due === 0}
                title="Le stesse domande del ripasso di oggi, come carte da girare"
                onClick={async () => {
                  try {
                    open(await call('quizCreate', { kind: 'review', source: 'due', count: 20, flashcards: true }))
                  } catch (e) {
                    toast(errorMessage(e), 'error')
                  }
                }}
              >
                <Icon name="flashcard" />
                Flashcard di oggi
              </button>
              <button className="btn" disabled={c.wrong === 0} onClick={() => void quick('wrong')}><Icon name="repeat" />
                Ripassa le sbagliate ({c.wrong})
              </button>
              <button className="btn" disabled={c.marked === 0} onClick={() => void quick('marked')}><Icon name="bookmarked" />
                Preferite ({c.marked})
              </button>
              <button className="btn" disabled={c.review === 0} onClick={() => void quick('review')}><Icon name="repeat" />
                Ripassa quelle da rivedere ({c.review})
              </button>
              <button className="btn" disabled={c.unseen === 0} onClick={() => void quick('unseen')}><Icon name="target" />
                Mai affrontate ({c.unseen})
              </button>
              <button className="btn" onClick={() => nav({ page: 'study' })}><Icon name="bookCheck" />
                Leggi domande e risposte
              </button>
              <button className="btn btn-ghost" onClick={() => setResetFor({ paniereIds: [], label: 'tutti i panieri' })}><Icon name="reset" />
                Azzera progressi
              </button>
            </div>
          )
        }
      </LoadState>

      <Section title="Nuova sessione" icon="play">
        <NewSessionForm onCreated={open} preset={flashcards ? { flashcards: true } : undefined} />
      </Section>

      <Section
        title="Sessioni recenti"
        icon="history"
        actions={
          <button
            className="btn btn-small"
            disabled={!sessions.data?.length}
            title="Salva lo storico delle sessioni in un file da aprire con Excel"
            onClick={async () => {
              try {
                const f = await call('exportResults')
                if (f) toast('Risultati esportati per Excel')
              } catch (e) {
                toast(errorMessage(e), 'error')
              }
            }}
          >
            <Icon name="csv" size={15} />
            Esporta per Excel
          </button>
        }
      >
        <LoadState state={sessions}>
          {(list) =>
            list.length === 0 ? (
              <p className="muted">Nessuna sessione ancora.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Sessione</th>
                    <th scope="col">Data</th>
                    <th scope="col">Risultato</th>
                    <th scope="col">Stato</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <button className="link" onClick={() => nav({ page: 'quiz-session', id: s.id })}>
                          {s.title}
                        </button>
                      </td>
                      <td>{formatDateTime(s.createdAt)}</td>
                      <td>
                        {s.finishedAt || s.feedback === 'immediate'
                          ? `${s.correct} giuste su ${s.total} · ${s.wrong} sbagliate · ${s.skipped} saltate`
                          : `${s.answered} risposte su ${s.total}`}
                      </td>
                      <td>{s.finishedAt ? 'Conclusa' : 'In corso'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </LoadState>
      </Section>

      <LoadState state={progress}>
        {(p) =>
          p.byPaniere.length > 0 && (
            <Section title="Progressi per paniere" icon="gauge">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Paniere</th>
                    <th scope="col">Domande</th>
                    <th scope="col">Affrontate</th>
                    <th scope="col">Giuste l’ultima volta</th>
                    <th scope="col">Sbagliate l’ultima volta</th>
                    <th scope="col"><span className="sr-only">Azioni</span></th>
                  </tr>
                </thead>
                <tbody>
                  {p.byPaniere.map((b) => (
                    <tr key={b.paniereId}>
                      <td>
                        {b.subjectName} › {b.paniereName}
                      </td>
                      <td>{b.eligible}</td>
                      <td>
                        {b.seen} ({pct(b.seen, b.eligible)})
                      </td>
                      <td>
                        {b.lastCorrect} ({pct(b.lastCorrect, b.seen)})
                      </td>
                      <td>{b.lastWrong}</td>
                      <td className="row-actions">
                        <button className="btn btn-small" onClick={() => nav({ page: 'study', paniereId: b.paniereId })} title="Leggi domande e risposte">
                          <Icon name="bookCheck" size={15} />
                          Leggi
                        </button>
                        <button
                          className="btn btn-small btn-ghost"
                          disabled={b.seen === 0}
                          onClick={() => setResetFor({ paniereIds: [b.paniereId], label: `${b.subjectName} › ${b.paniereName}` })}
                          title="Azzera i progressi di questo paniere"
                        >
                          <Icon name="reset" size={15} />
                          Azzera
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="muted small">
                I dati vengono solo dalle risposte che hai dato nei quiz. “Giuste l’ultima volta” considera l’ultima risposta data a
                ogni domanda; le domande saltate non contano.
              </p>
            </Section>
          )
        }
      </LoadState>
      {resetFor && (
        <ResetDialog
          target={resetFor}
          onClose={() => setResetFor(null)}
          onDone={() => {
            setResetFor(null)
            progress.reload()
            counts.reload()
          }}
        />
      )}
    </>
  )
}

function ResetDialog({ target, onClose, onDone }: { target: { paniereIds: string[]; label: string }; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [progress, setProgress] = useState(true)
  const [marks, setMarks] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const n = await call('quizResetProgress', { paniereIds: target.paniereIds, progress, marks })
      toast(`Azzerato: ${plural(n, 'domanda', 'domande')}.`, 'success')
      onDone()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Azzera i progressi" open onClose={onClose}>
      <p>
        Per <strong>{target.label}</strong>:
      </p>
      <div className="reset-options">
        <label className="check">
          <input type="checkbox" checked={progress} onChange={(e) => setProgress(e.target.checked)} /> Affrontate, giuste e sbagliate (“da
          ripassare”): le domande tornano “mai affrontate”
        </label>
        <label className="check">
          <input type="checkbox" checked={marks} onChange={(e) => setMarks(e.target.checked)} /> Preferite
        </label>
      </div>
      <p className="muted small">
        Lo storico delle sessioni resta consultabile. Per cancellarlo usa Impostazioni › Dati. Le segnalazioni “da rivedere” vengono dalla
        verifica delle risposte e non si azzerano da qui.
      </p>
      <div className="actions">
        <button className="btn btn-danger" disabled={busy || (!progress && !marks)} onClick={() => void run()}>
          <Icon name="reset" />
          {busy ? 'Azzeramento…' : 'Azzera'}
        </button>
        <button className="btn" onClick={onClose}>
          Annulla
        </button>
      </div>
    </Modal>
  )
}

const OUTCOME_TEXT = { correct: 'Giusta', wrong: 'Sbagliata', skipped: 'Saltata' } as const
const OUTCOME_CLASS = { correct: 'tag-ok', wrong: 'tag-error', skipped: 'tag-muted' } as const

function ReferenceWarning({ item }: { item: QuizItemView }) {
  if (!item.verificationState || !['review', 'temp_error'].includes(item.verificationState)) return null
  return (
    <p className="banner banner-info small">
      Attenzione: la verifica segnala questa domanda come “{STATE_LABEL[item.verificationState]}”. La risposta di riferimento
      potrebbe non essere corretta: controllala nel dettaglio della domanda.
    </p>
  )
}

function ItemFeedback({ item, hideNote = false }: { item: QuizItemView; hideNote?: boolean }) {
  const nav = useNav()
  if (item.outcome === null && item.referenceAnswer === null) return null
  return (
    <div className={`quiz-feedback${item.outcome ? ` quiz-feedback-${item.outcome}` : ''}`} role="status">
      {item.outcome && (
        <span className={`tag ${OUTCOME_CLASS[item.outcome]}`}>
          <Icon name={item.outcome === 'correct' ? 'ok' : item.outcome === 'wrong' ? 'error' : 'skip'} size={13} />
          {OUTCOME_TEXT[item.outcome]}
        </span>
      )}
      {item.kind === 'multiple_choice' && item.expected && (
        <p>
          Risposta indicata dalla fonte: <strong>{item.expected.join(', ')}</strong>
          {item.selected.length > 0 && <> · la tua: {item.selected.join(', ')}</>}
        </p>
      )}
      {item.kind === 'open' && item.referenceAnswer !== null && item.answered && (
        <div>
          <p className="muted small">Risposta indicata dalla fonte</p>
          <p className="prewrap">{item.referenceAnswer}</p>
          {item.openAnswer && (
            <>
              <p className="muted small">La tua risposta</p>
              <p className="prewrap">{item.openAnswer}</p>
            </>
          )}
        </div>
      )}
      <ReferenceWarning item={item} />
      {item.questionId && (item.note || item.outcome === 'wrong' || !hideNote) && (
        <PersonalNote key={item.questionId} questionId={item.questionId} initial={item.note} compact />
      )}
      {item.questionId && (
        <button className="link small" onClick={() => nav({ page: 'question', id: item.questionId! })}>
          Apri la domanda
        </button>
      )}
    </div>
  )
}

function MarkButton({ questionId, initial }: { questionId: string; initial: boolean }) {
  const toast = useToast()
  const [marked, setMarked] = useState(initial)
  useEffect(() => setMarked(initial), [questionId, initial])
  const toggle = async () => {
    const next = !marked
    setMarked(next)
    try {
      await call('questionSetMarked', questionId, next)
    } catch (e) {
      setMarked(!next)
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <button
      className={`btn btn-small${marked ? ' btn-on' : ''}`}
      aria-pressed={marked}
      title={marked ? 'Togli dalle preferite' : 'Aggiungi alle preferite per ripassarla'}
      onClick={() => void toggle()}
    >
      <Icon name={marked ? 'bookmarked' : 'bookmark'} size={15} />
      {marked ? 'Preferita' : 'Segna'}
    </button>
  )
}

/** Conto alla rovescia della simulazione; allo scadere chiude la sessione. */
function Countdown({ createdAt, minutes, onExpire }: { createdAt: string; minutes: number; onExpire: () => void }) {
  const end = Date.parse(createdAt) + minutes * 60_000
  const [left, setLeft] = useState(() => end - Date.now())
  const fired = useRef(false)
  useEffect(() => {
    const t = setInterval(() => setLeft(end - Date.now()), 1000)
    return () => clearInterval(t)
  }, [end])
  useEffect(() => {
    if (left <= 0 && !fired.current) {
      fired.current = true
      onExpire()
    }
  }, [left <= 0])
  const sec = Math.max(0, Math.round(left / 1000))
  const text = `${Math.floor(sec / 3600) > 0 ? `${Math.floor(sec / 3600)}:` : ''}${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
  return (
    <span className={`quiz-timer${sec <= 60 ? ' quiz-timer-low' : ''}`} role="timer" aria-label={`Tempo rimasto ${text}`}>
      <Icon name="timer" size={16} />
      {text}
    </span>
  )
}

function QuestionCard({ view, item, onView }: { view: QuizView; item: QuizItemView; onView: (v: QuizView) => void }) {
  const toast = useToast()
  const [selected, setSelected] = useState<string[]>([])
  const [text, setText] = useState('')
  const [revealed, setRevealed] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setSelected([])
    setText('')
    setRevealed(false)
  }, [item.id])

  const send = async (answer: QuizAnswerInput) => {
    setBusy(true)
    try {
      onView(await call('quizAnswer', view.session.id, item.id, answer))
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const toggle = (l: string) => setSelected((s) => (s.includes(l) ? s.filter((x) => x !== l) : [...s, l]))

  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const busyRef = useRef(busy)
  busyRef.current = busy

  // Tastiera: una lettera seleziona l'opzione, Invio conferma.
  useEffect(() => {
    if (item.answered || item.kind !== 'multiple_choice') return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        if (selectedRef.current.length > 0 && !busyRef.current) {
          e.preventDefault()
          void send({ type: 'choice', selected: selectedRef.current })
        }
        return
      }
      const l = e.key.toUpperCase()
      if (l.length === 1 && item.options.some((o) => o.letter === l)) {
        e.preventDefault()
        toggle(l)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item.id, item.answered])

  return (
    <article className="panel quiz-card" aria-labelledby={`q-${item.id}`}>
      <div className="study-head">
        <p className="muted small">
          Domanda {item.position + 1} di {view.items.length} · {item.kind === 'multiple_choice' ? 'scelta multipla' : 'risposta aperta'}
        </p>
        {item.questionId && view.session.kind !== 'exam' && <MarkButton questionId={item.questionId} initial={item.marked} />}
      </div>
      <h2 id={`q-${item.id}`} className="quiz-question prewrap">
        {item.text}
      </h2>

      {item.kind === 'multiple_choice' ? (
        <fieldset className="quiz-options" disabled={item.answered || busy}>
          <legend className="sr-only">Opzioni</legend>
          {item.options.map((o) => {
            const chosen = item.answered ? item.selected.includes(o.letter) : selected.includes(o.letter)
            const right = item.expected?.includes(o.letter)
            return (
              <label
                key={o.letter}
                className={`quiz-option${chosen ? ' quiz-option-chosen' : ''}${item.expected ? (right ? ' quiz-option-right' : chosen ? ' quiz-option-wrong' : '') : ''}`}
              >
                <input type="checkbox" checked={chosen} onChange={() => toggle(o.letter)} />
                <span className="quiz-letter">{o.letter}</span>
                <span className="prewrap">{o.text}</span>
              </label>
            )
          })}
        </fieldset>
      ) : (
        !item.answered && (
          <div className="field">
            <label htmlFor={`open-${item.id}`}>La tua risposta (facoltativa)</label>
            <textarea id={`open-${item.id}`} rows={5} value={text} onChange={(e) => setText(e.target.value)} disabled={revealed} />
          </div>
        )
      )}

      {!item.answered && item.kind === 'open' && revealed && (
        <div className="quiz-feedback">
          <p className="muted small">Risposta indicata dalla fonte</p>
          <p className="prewrap">{item.referenceAnswer}</p>
          <ReferenceWarning item={item} />
          <p>La tua risposta era corretta?</p>
          <div className="actions">
            <button className="btn btn-primary" disabled={busy} onClick={() => void send({ type: 'open', text, selfAssessment: 'correct' })}><Icon name="thumbUp" />
              Sì, era giusta
            </button>
            <button className="btn" disabled={busy} onClick={() => void send({ type: 'open', text, selfAssessment: 'wrong' })}><Icon name="thumbDown" />
              No, era sbagliata
            </button>
          </div>
        </div>
      )}

      {item.answered ? (
        <ItemFeedback item={item} />
      ) : (
        <div className="actions">
          {item.kind === 'multiple_choice' ? (
            <button className="btn btn-primary" disabled={busy || selected.length === 0} onClick={() => void send({ type: 'choice', selected })}><Icon name="check" />
              Conferma
            </button>
          ) : (
            !revealed && (
              <button className="btn btn-primary" onClick={() => setRevealed(true)}><Icon name="eye" />
                Mostra la risposta
              </button>
            )
          )}
          <button className="btn" disabled={busy} onClick={() => void send({ type: 'skip' })}><Icon name="skip" />
            Salta
          </button>
          {item.kind === 'multiple_choice' && <span className="muted small">Lettere della tastiera per scegliere, Invio per confermare. Possono esserci più opzioni corrette.</span>}
        </div>
      )}
      {item.answered && view.session.feedback === 'end' && !view.session.finishedAt && item.kind === 'multiple_choice' && (
        <p className="muted small">Risposta registrata. La correzione arriva alla fine della sessione.</p>
      )}
    </article>
  )
}

/** Flashcard: fronte con la domanda, retro con la risposta; poi "la so" o "non la so". */
function FlashCard({ view, item, onView, onNext }: { view: QuizView; item: QuizItemView; onView: (v: QuizView) => void; onNext: () => void }) {
  const toast = useToast()
  const [flipped, setFlipped] = useState(item.answered)
  const [busy, setBusy] = useState(false)
  useEffect(() => setFlipped(item.answered), [item.id])
  const grade = async (ok: boolean) => {
    if (busy || item.answered) return
    setBusy(true)
    try {
      onView(await call('quizAnswer', view.session.id, item.id, { type: 'open', text: '', selfAssessment: ok ? 'correct' : 'wrong' }))
      onNext()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const gradeRef = useRef(grade)
  gradeRef.current = grade
  // Spazio gira la carta; dopo averla girata: 1 o → = la so, 2 o ← = non la so.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return
      if (document.querySelector('dialog[open]')) return
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        setFlipped((f) => !f)
      } else if (flipped && !item.answered && (e.key === '1' || e.key === 'ArrowRight')) {
        e.preventDefault()
        void gradeRef.current(true)
      } else if (flipped && !item.answered && (e.key === '2' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        void gradeRef.current(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [item.id, flipped, item.answered])

  return (
    <article className="flash-wrap" aria-labelledby={`fc-${item.id}`}>
      <p className="muted small">
        Carta {item.position + 1} di {view.items.length}
        {item.answered && (
          <span className={`tag ${OUTCOME_CLASS[item.outcome ?? 'skipped']}`}>
            {item.outcome === 'correct' ? 'La sapevi' : item.outcome === 'wrong' ? 'Da ripassare' : 'Saltata'}
          </span>
        )}
      </p>
      <button
        className={`flashcard${flipped ? ' flipped' : ''}`}
        onClick={() => setFlipped((f) => !f)}
        aria-pressed={flipped}
        aria-label={flipped ? 'Mostra la domanda' : 'Gira la carta e mostra la risposta'}
      >
        <span className="flash-face flash-front">
          <span className="flash-side">Domanda</span>
          <span id={`fc-${item.id}`} className="flash-text prewrap">
            {item.text}
          </span>
          {item.kind === 'multiple_choice' && (
            <span className="flash-options">
              {item.options.map((o) => (
                <span key={o.letter}>
                  <b>{o.letter}</b> {o.text}
                </span>
              ))}
            </span>
          )}
          <span className="flash-hint">Clic o Spazio per girare</span>
        </span>
        <span className="flash-face flash-back">
          <span className="flash-side">Risposta</span>
          <span className="flash-q clamp-2">{item.text}</span>
          {item.kind === 'multiple_choice' ? (
            <span className="flash-options">
              {item.options
                .filter((o) => item.expected?.includes(o.letter))
                .map((o) => (
                  <span key={o.letter} className="flash-right">
                    <b>{o.letter}</b> {o.text}
                  </span>
                ))}
            </span>
          ) : (
            <span className="flash-text prewrap">{item.referenceAnswer || '—'}</span>
          )}
        </span>
      </button>
      {flipped && (
        <div className="flash-after">
          <ReferenceWarning item={item} />
          {item.questionId && <PersonalNote key={item.questionId} questionId={item.questionId} initial={item.note} compact />}
        </div>
      )}
      <div className="actions flash-actions">
        {!flipped ? (
          <button className="btn btn-primary" onClick={() => setFlipped(true)}>
            <Icon name="flashcard" />
            Gira la carta <kbd>Spazio</kbd>
          </button>
        ) : item.answered ? (
          <button className="btn btn-primary" onClick={onNext}>
            <Icon name="next" />
            Avanti
          </button>
        ) : (
          <>
            <button className="btn btn-danger-soft" disabled={busy} onClick={() => void grade(false)}>
              <Icon name="thumbDown" />
              Non la so <kbd>2</kbd>
            </button>
            <button className="btn btn-success" disabled={busy} onClick={() => void grade(true)}>
              <Icon name="thumbUp" />
              La so <kbd>1</kbd>
            </button>
          </>
        )}
      </div>
    </article>
  )
}

function Results({ view }: { view: QuizView }) {
  const nav = useNav()
  const toast = useToast()
  const s = view.session
  const graded = s.correct + s.wrong
  return (
    <>
      <section className="panel quiz-result" aria-label="Risultato">
        <IconBadge
          name={graded > 0 && s.correct / graded >= 0.6 ? 'trophy' : 'target'}
          tone={graded > 0 && s.correct / graded >= 0.6 ? 'success' : 'violet'}
          size={26}
        />
        <p className="quiz-score">
          {s.correct} su {s.total}
        </p>
        <p className="muted">
          {s.wrong} sbagliate · {s.skipped} saltate · {pct(s.correct, graded)} delle risposte date
        </p>
        {s.scoring && (
          <p className="quiz-points">
            Punteggio: <strong>{quizScore(s)?.toLocaleString('it-IT')}</strong>{' '}
            <span className="muted small">
              su {(s.total * s.scoring.correct).toLocaleString('it-IT')} (giusta {s.scoring.correct}, sbagliata {s.scoring.wrong}, non data{' '}
              {s.scoring.blank})
            </span>
          </p>
        )}
        <div className="actions">
          {s.wrong > 0 && (
            <button
              className="btn btn-primary"
              onClick={async () => {
                try {
                  const v = await call('quizCreate', { kind: 'review', source: 'wrong', count: 50 })
                  nav({ page: 'quiz-session', id: v.session.id })
                } catch (e) {
                  toast(errorMessage(e), 'error')
                }
              }}
            ><Icon name="repeat" />
              Ripassa le sbagliate
            </button>
          )}
          <button className="btn" onClick={() => nav({ page: 'quiz' })}><Icon name="back" />
            Torna ai quiz
          </button>
        </div>
      </section>
      <ol className="quiz-review-list">
        {view.items.map((i) => (
          <li key={i.id} className="panel">
            <p className="prewrap">
              <strong>{i.position + 1}.</strong> {i.text}
            </p>
            {i.kind === 'multiple_choice' && (
              <ul className="plain-list small">
                {i.options.map((o) => (
                  <li key={o.letter} className={i.expected?.includes(o.letter) ? 'quiz-right-text' : i.selected.includes(o.letter) ? 'quiz-wrong-text' : ''}>
                    {o.letter}. {o.text}
                  </li>
                ))}
              </ul>
            )}
            <ItemFeedback item={i} hideNote={i.outcome === 'correct'} />
          </li>
        ))}
      </ol>
    </>
  )
}

export function QuizSessionPage({ id }: { id: string }) {
  const nav = useNav()
  const toast = useToast()
  const loaded = useLoad(() => call('quizGet', id), [id])
  const [view, setView] = useState<QuizView | null>(null)
  const [index, setIndex] = useState<number | null>(null)
  const [confirmFinish, setConfirmFinish] = useState(false)
  const v = view ?? loaded.data
  const firstOpen = useMemo(() => (v ? Math.max(0, v.items.findIndex((i) => !i.answered)) : 0), [v?.session.id])
  const current = index ?? firstOpen
  const remaining = v ? v.items.filter((i) => !i.answered).length : 0

  const finish = async () => {
    try {
      setView(await call('quizFinish', id))
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  // Simulazione a schermo intero: si esce alla fine o lasciando la pagina.
  const [full, setFull] = useState(() => takeFullscreen(id))
  const finished = !!v?.session.finishedAt
  useEffect(() => {
    if (finished && full) {
      forgetFullscreen()
      setFull(false)
      void call('setFullScreen', false).catch(() => false)
    }
  }, [finished, full])
  useEffect(
    () => () => {
      if (takeFullscreen(id)) {
        forgetFullscreen()
        void call('setFullScreen', false).catch(() => false)
      }
    },
    [id]
  )
  // Esc o F11 possono cambiare lo schermo intero: il pulsante segue lo stato reale.
  useEffect(() => {
    const sync = () => setFull(window.innerWidth >= screen.width && window.innerHeight >= screen.height)
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [])
  const toggleFull = async () => {
    const on = await call('setFullScreen', !full).catch(() => full)
    setFull(on)
    if (on) rememberFullscreen(id)
    else forgetFullscreen()
  }

  return (
    <>
      <PageHeader
        title={v?.session.title ?? 'Quiz'}
        icon={v?.session.flashcards ? 'flashcard' : v?.session.kind === 'exam' ? 'trophy' : v?.session.kind === 'review' ? 'repeat' : 'quiz'}
        tone="violet"
        crumbs={[{ label: 'Quiz', onClick: () => nav({ page: 'quiz' }) }]}
        actions={
          v &&
          !v.session.finishedAt && (
            <>
              {v.session.timeLimitMinutes > 0 && (
                <Countdown
                  createdAt={v.session.createdAt}
                  minutes={v.session.timeLimitMinutes}
                  onExpire={() => {
                    toast('Tempo scaduto: la simulazione è conclusa.')
                    void finish()
                  }}
                />
              )}
              {v.session.kind === 'exam' && (
                <button className="btn btn-ghost" onClick={() => void toggleFull()} title={full ? 'Esci dallo schermo intero' : 'Schermo intero, come in aula'}>
                  <Icon name={full ? 'exitFullscreen' : 'fullscreen'} />
                  {full ? 'Esci da schermo intero' : 'Schermo intero'}
                </button>
              )}
              <button className="btn" onClick={() => (remaining > 0 ? setConfirmFinish(true) : void finish())}><Icon name="flag" />
                Termina
              </button>
            </>
          )
        }
      />
      <LoadState state={loaded}>
        {() =>
          v &&
          (v.session.finishedAt ? (
            <Results view={v} />
          ) : (
            <>
              <div className="quiz-progress" aria-label={`Hai risposto a ${v.items.length - remaining} domande su ${v.items.length}`}>
                <div className="quiz-progress-bar" style={{ width: `${((v.items.length - remaining) / v.items.length) * 100}%` }} />
              </div>
              <nav className="quiz-dots" aria-label="Domande della sessione">
                {v.items.map((i, n) => (
                  <button
                    key={i.id}
                    className={`quiz-dot${n === current ? ' quiz-dot-current' : ''}${i.answered ? ` quiz-dot-${i.outcome ?? 'answered'}` : ''}`}
                    aria-label={`Domanda ${n + 1}${i.answered ? ', risposta data' : ''}`}
                    aria-current={n === current ? 'step' : undefined}
                    onClick={() => setIndex(n)}
                  >
                    {n + 1}
                  </button>
                ))}
              </nav>
              {v.session.flashcards ? (
                <FlashCard
                  view={v}
                  item={v.items[current]!}
                  onView={setView}
                  onNext={() => {
                    if (current < v.items.length - 1) setIndex(current + 1)
                  }}
                />
              ) : (
                <QuestionCard view={v} item={v.items[current]!} onView={setView} />
              )}
              <div className="actions quiz-nav">
                <button className="btn" disabled={current === 0} onClick={() => setIndex(current - 1)}><Icon name="back" />
                  Precedente
                </button>
                {current < v.items.length - 1 ? (
                  <button className={`btn${v.items[current]!.answered ? ' btn-primary' : ''}`} onClick={() => setIndex(current + 1)}><Icon name="next" />
                    Successiva
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => (remaining > 0 ? setConfirmFinish(true) : void finish())}><Icon name="trophy" />
                    Vedi i risultati
                  </button>
                )}
              </div>
            </>
          ))
        }
      </LoadState>
      <ConfirmDialog
        open={confirmFinish}
        title="Terminare la sessione?"
        confirmLabel="Termina"
        message={<p>{plural(remaining, 'domanda senza risposta verrà segnata', 'domande senza risposta verranno segnate')} come saltata.</p>}
        onCancel={() => setConfirmFinish(false)}
        onConfirm={async () => {
          setConfirmFinish(false)
          await finish()
        }}
      />
      {loaded.error && (
        <p className="muted">
          <button className="link" onClick={() => nav({ page: 'quiz' })}>
            Torna ai quiz
          </button>
        </p>
      )}
    </>
  )
}
