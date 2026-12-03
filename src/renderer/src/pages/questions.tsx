/**
 * Domande: elenco con ricerca e filtri, editor e dettaglio.
 */
import { useEffect, useState, type FormEvent } from 'react'
import { optionLetter, type Question, type QuestionKind, type QuestionListItem } from '../../../core/model'
import { call, errorMessage, fieldErrors } from '../api'
import { ConfirmDialog, EmptyState, Field, LoadState, PageHeader, formatDateTime, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'
import { StateTag, VerificationPanel } from './verification'
import { STATE_LABEL, VERIFICATION_STATES, type VerificationState } from '../../../core/verification/types'
import { Icon } from '../components/icons'

const KIND_LABEL: Record<QuestionKind, string> = {
  multiple_choice: 'Scelta multipla',
  open: 'Aperta'
}

export function QuestionTable({ items, showPath }: { items: QuestionListItem[]; showPath: boolean }) {
  const nav = useNav()
  return (
    <table className="table table-clickable">
      <thead>
        <tr>
          <th scope="col">Domanda</th>
          <th scope="col">Tipo</th>
          <th scope="col">Risposta originale</th>
          <th scope="col">Verifica</th>
          {showPath && <th scope="col">Paniere</th>}
          <th scope="col">Ultima modifica</th>
        </tr>
      </thead>
      <tbody>
        {items.map((q) => (
          <tr key={q.id} onClick={(e) => (e.target as HTMLElement).closest('button') || nav({ page: 'question', id: q.id })}>
            <td>
              <button className="link question-link" onClick={() => nav({ page: 'question', id: q.id })}>
                {q.text.length > 160 ? `${q.text.slice(0, 160)}…` : q.text}
              </button>
            </td>
            <td>
              <span className="kind-cell">
                <Icon name={q.kind === 'multiple_choice' ? 'quiz' : 'note'} />
                {KIND_LABEL[q.kind]}
              </span>
              {q.kind === 'multiple_choice' && <span className="cell-sub">{q.optionCount} opzioni</span>}
            </td>
            <td>
              {q.hasOriginalAnswer ? (
                <span className="tag tag-neutral">
                  <Icon name="check" size={13} />
                  Indicata
                </span>
              ) : (
                <span className="tag tag-warn">
                  <Icon name="alert" size={13} />
                  Non indicata
                </span>
              )}
            </td>
            <td>
              <StateTag state={q.verificationState} />
            </td>
            {showPath && (
              <td title={`${q.courseName} › ${q.subjectName} › ${q.paniereName}`}>
                {q.paniereName}
                <span className="cell-sub">
                  {q.courseName} › {q.subjectName}
                </span>
              </td>
            )}
            <td className="muted nowrap">{formatDateTime(q.updatedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ---------------------------------------------------------------------------
// Elenco globale
// ---------------------------------------------------------------------------

export function QuestionsPage() {
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [courseId, setCourseId] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [paniereId, setPaniereId] = useState('')
  const [kind, setKind] = useState<'' | QuestionKind>('')
  const [vstate, setVstate] = useState<'' | VerificationState>('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 250)
    return () => clearTimeout(t)
  }, [search])

  const courses = useLoad(() => call('listCourses'), [])
  const subjects = useLoad(async () => (courseId ? call('listSubjects', courseId) : []), [courseId])
  const panieri = useLoad(async () => (subjectId ? call('listPanieri', subjectId) : []), [subjectId])
  const limit = 500
  const questions = useLoad(
    () =>
      call('listQuestions', {
        search: debounced,
        courseId: courseId || undefined,
        subjectId: subjectId || undefined,
        paniereId: paniereId || undefined,
        kind: kind || undefined,
        verificationState: vstate || undefined,
        limit
      }),
    [debounced, courseId, subjectId, paniereId, kind, vstate]
  )

  return (
    <>
      <PageHeader title="Domande" subtitle="Cerca e filtra tutte le domande salvate." icon="question" help="domande" />
      <div className="toolbar filters">
        <div className="filter-search">
          <label htmlFor="q-search">Cerca</label>
          <input
            id="q-search"
            type="search"
            placeholder="Testo di domande, opzioni e risposte…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="q-course">Corso</label>
          <select
            id="q-course"
            value={courseId}
            onChange={(e) => {
              setCourseId(e.target.value)
              setSubjectId('')
              setPaniereId('')
            }}
          >
            <option value="">Tutti</option>
            {courses.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q-subject">Materia</label>
          <select
            id="q-subject"
            value={subjectId}
            disabled={!courseId}
            onChange={(e) => {
              setSubjectId(e.target.value)
              setPaniereId('')
            }}
          >
            <option value="">Tutte</option>
            {subjects.data?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q-paniere">Paniere</label>
          <select id="q-paniere" value={paniereId} disabled={!subjectId} onChange={(e) => setPaniereId(e.target.value)}>
            <option value="">Tutti</option>
            {panieri.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q-kind">Tipo</label>
          <select id="q-kind" value={kind} onChange={(e) => setKind(e.target.value as '' | QuestionKind)}>
            <option value="">Tutti</option>
            <option value="multiple_choice">Scelta multipla</option>
            <option value="open">Aperta</option>
          </select>
        </div>
        <div>
          <label htmlFor="q-vstate">Verifica</label>
          <select id="q-vstate" value={vstate} onChange={(e) => setVstate(e.target.value as '' | VerificationState)}>
            <option value="">Tutti gli stati</option>
            {VERIFICATION_STATES.map((st) => (
              <option key={st} value={st}>
                {STATE_LABEL[st]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <LoadState state={questions}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="Nessuna domanda trovata"
              text={
                debounced || courseId || kind || vstate
                  ? 'Prova a modificare la ricerca o i filtri.'
                  : 'Le domande si aggiungono dentro un paniere: vai in Corsi, apri una materia e poi un paniere.'
              }
            />
          ) : (
            <>
              <p className="muted" role="status">
                {list.length === limit ? `Prime ${limit} domande: affina la ricerca per vederne altre.` : `${list.length} risultati`}
              </p>
              <QuestionTable items={list} showPath />
            </>
          )
        }
      </LoadState>
    </>
  )
}

// ---------------------------------------------------------------------------
// Editor (nuova domanda o modifica)
// ---------------------------------------------------------------------------

interface OptionDraft {
  key: number
  text: string
  isOriginalCorrect: boolean
}

let nextKey = 1
const draft = (text = '', isOriginalCorrect = false): OptionDraft => ({ key: nextKey++, text, isOriginalCorrect })

export function QuestionEditorPage({ id, paniereId }: { id?: string; paniereId?: string }) {
  const nav = useNav()
  const toast = useToast()
  const ctx = useLoad(async () => {
    const question = id ? await call('getQuestion', id) : null
    const paniere = await call('getPaniere', question?.paniereId ?? paniereId!)
    const subject = await call('getSubject', paniere.subjectId)
    const course = await call('getCourse', subject.courseId)
    return { question, paniere, subject, course }
  }, [id, paniereId])

  const [kind, setKind] = useState<QuestionKind>('multiple_choice')
  const [text, setText] = useState('')
  const [options, setOptions] = useState<OptionDraft[]>(() => [draft(), draft(), draft(), draft()])
  const [answer, setAnswer] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    const q = ctx.data?.question
    if (!q) return
    setKind(q.kind)
    setText(q.text)
    setOptions(q.options.length ? q.options.map((o) => draft(o.text, o.isOriginalCorrect)) : [draft(), draft()])
    setAnswer(q.originalAnswerText)
    setNotes(q.notes)
  }, [ctx.data])

  const submit = async (e: FormEvent, andNew = false) => {
    e.preventDefault()
    if (!ctx.data) return
    setBusy(true)
    setErrors({})
    setError(null)
    const input = {
      paniereId: ctx.data.paniere.id,
      kind,
      text,
      notes,
      originalAnswerText: kind === 'open' ? answer : '',
      options:
        kind === 'multiple_choice'
          ? options
              .filter((o) => o.text.trim() !== '' || o.isOriginalCorrect)
              .map((o) => ({ text: o.text, isOriginalCorrect: o.isOriginalCorrect }))
          : []
    }
    try {
      if (id) {
        await call('updateQuestion', id, input)
        toast('Domanda aggiornata')
        nav({ page: 'question', id })
        ctx.reload()
      } else {
        const created = await call('createQuestion', input)
        toast('Domanda salvata')
        if (andNew) {
          setText('')
          setAnswer('')
          setNotes('')
          setOptions([draft(), draft(), draft(), draft()])
          document.getElementById('question-text')?.focus()
        } else {
          nav({ page: 'question', id: created.id })
        }
      }
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const setOption = (key: number, patch: Partial<OptionDraft>) =>
    setOptions((l) => l.map((o) => (o.key === key ? { ...o, ...patch } : o)))

  return (
    <LoadState state={ctx}>
      {({ paniere, subject, course, question }) => (
        <>
          <PageHeader
            crumbs={[
              { label: course.name, onClick: () => nav({ page: 'course', id: course.id }) },
              { label: subject.name, onClick: () => nav({ page: 'subject', id: subject.id }) },
              { label: paniere.name, onClick: () => nav({ page: 'paniere', id: paniere.id }) }
            ]}
            title={question ? 'Modifica domanda' : 'Nuova domanda'}
            icon={question ? 'edit' : 'plus'}
            actions={
              question && (
                <button className="btn btn-danger-ghost" onClick={() => setConfirmDelete(true)}><Icon name="trash" />
                  Elimina domanda
                </button>
              )
            }
          />
          <form className="editor" onSubmit={(e) => submit(e)} noValidate>
            <fieldset className="kind-switch">
              <legend>Tipo di domanda</legend>
              {(['multiple_choice', 'open'] as const).map((k) => (
                <label key={k} className={`chip${kind === k ? ' chip-active' : ''}`}>
                  <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                  {KIND_LABEL[k]}
                </label>
              ))}
            </fieldset>

            <Field label="Testo della domanda" error={errors.text}>
              {(p) => (
                <textarea {...p} id="question-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
              )}
            </Field>

            {kind === 'multiple_choice' ? (
              <fieldset className="options">
                <legend>Opzioni di risposta</legend>
                <p className="hint">
                  Segna l’opzione indicata come corretta dalla tua fonte (libro, paniere, docente). È la{' '}
                  <strong>risposta originale</strong>: resterà distinta dalle verifiche automatiche delle prossime milestone.
                  Se la fonte non la indica, lasciala vuota.
                </p>
                {errors.options && (
                  <p className="error-text" role="alert">
                    {errors.options}
                  </p>
                )}
                <ol className="option-list">
                  {options.map((o, i) => (
                    <li key={o.key} className="option-row">
                      <span className="option-letter" aria-hidden="true">
                        {optionLetter(i)}
                      </span>
                      <input
                        aria-label={`Testo dell’opzione ${optionLetter(i)}`}
                        value={o.text}
                        onChange={(e) => setOption(o.key, { text: e.target.value })}
                        aria-invalid={!!errors[`options.${i}.text`]}
                      />
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={o.isOriginalCorrect}
                          onChange={(e) => setOption(o.key, { isOriginalCorrect: e.target.checked })}
                        />
                        Corretta secondo la fonte
                      </label>
                      <button
                        type="button"
                        className="btn btn-small btn-ghost"
                        aria-label={`Rimuovi opzione ${optionLetter(i)}`}
                        disabled={options.length <= 2}
                        onClick={() => setOptions((l) => l.filter((x) => x.key !== o.key))}
                      ><Icon name="trash" />
                        Rimuovi
                      </button>
                    </li>
                  ))}
                </ol>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={options.length >= 26}
                  onClick={() => setOptions((l) => [...l, draft()])}
                ><Icon name="plus" />
                  Aggiungi opzione
                </button>
              </fieldset>
            ) : (
              <Field
                label="Risposta originale (facoltativa)"
                error={errors.originalAnswerText}
                hint="La risposta così come indicata dalla tua fonte. Resterà distinta dalle verifiche automatiche."
              >
                {(p) => <textarea {...p} rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} />}
              </Field>
            )}

            <Field label="Note personali (facoltative)" error={errors.notes}>
              {(p) => <textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
            </Field>

            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="btn"
                onClick={() => nav(question ? { page: 'question', id: question.id } : { page: 'paniere', id: paniere.id })}
                disabled={busy}
              ><Icon name="close" />
                Annulla
              </button>
              {!question && (
                <button type="button" className="btn" disabled={busy} onClick={(e) => submit(e, true)}><Icon name="save" />
                  Salva e aggiungi un’altra
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="save" />
                {busy ? 'Salvataggio…' : 'Salva domanda'}
              </button>
            </div>
          </form>
          {question && (
            <ConfirmDialog
              open={confirmDelete}
              title="Eliminare la domanda?"
              danger
              confirmLabel="Elimina definitivamente"
              message={<p>La domanda e le sue opzioni verranno eliminate. L’operazione non si può annullare.</p>}
              onCancel={() => setConfirmDelete(false)}
              onConfirm={async () => {
                await call('deleteQuestion', question.id)
                toast('Domanda eliminata')
                nav({ page: 'paniere', id: paniere.id })
              }}
            />
          )}
        </>
      )}
    </LoadState>
  )
}

// ---------------------------------------------------------------------------
// Dettaglio domanda (sola lettura)
// ---------------------------------------------------------------------------

export function QuestionDetailPage({ id }: { id: string }) {
  const nav = useNav()
  const ctx = useLoad(async () => {
    const question = await call('getQuestion', id)
    const paniere = await call('getPaniere', question.paniereId)
    const subject = await call('getSubject', paniere.subjectId)
    const course = await call('getCourse', subject.courseId)
    return { question, paniere, subject, course }
  }, [id])

  return (
    <LoadState state={ctx}>
      {({ question: q, paniere, subject, course }) => {
        const marked = q.options.filter((o) => o.isOriginalCorrect)
        return (
          <>
            <PageHeader
              crumbs={[
                { label: course.name, onClick: () => nav({ page: 'course', id: course.id }) },
                { label: subject.name, onClick: () => nav({ page: 'subject', id: subject.id }) },
                { label: paniere.name, onClick: () => nav({ page: 'paniere', id: paniere.id }) }
              ]}
              title="Domanda"
              icon={q.kind === 'multiple_choice' ? 'quiz' : 'note'}
              subtitle={`${KIND_LABEL[q.kind]} · ${q.origin === 'manual' ? 'inserita manualmente' : `importata da ${q.origin.toUpperCase()}`} · modificata ${formatDateTime(q.updatedAt)}`}
              actions={
                <button className="btn btn-primary" onClick={() => nav({ page: 'edit-question', id: q.id })}><Icon name="edit" />
                  Modifica
                </button>
              }
            />
            <article className="question-detail">
              <p className="question-text">{q.text}</p>

              {q.kind === 'multiple_choice' && (
                <ol className="option-view">
                  {q.options.map((o) => (
                    <li key={o.id} className={o.isOriginalCorrect ? 'option-marked' : ''}>
                      <span className="option-letter" aria-hidden="true">
                        {optionLetter(o.position)}
                      </span>
                      <span>{o.text}</span>
                      {o.isOriginalCorrect && <span className="tag tag-neutral">Indicata dalla fonte</span>}
                    </li>
                  ))}
                </ol>
              )}

              <div className="answer-stack">
                <section className="panel">
                  <h2>Risposta originale</h2>
                  {q.kind === 'multiple_choice' ? (
                    marked.length ? (
                      <p>
                        {marked.length === 1 ? 'Opzione' : 'Opzioni'}{' '}
                        <strong>{marked.map((o) => optionLetter(o.position)).join(', ')}</strong>, come indicato dalla fonte.
                      </p>
                    ) : (
                      <p className="muted">La fonte non indica una risposta.</p>
                    )
                  ) : q.originalAnswerText ? (
                    <p className="preserve">{q.originalAnswerText}</p>
                  ) : (
                    <p className="muted">La fonte non indica una risposta.</p>
                  )}
                </section>
                <VerificationPanel question={q} />
              </div>

              {q.importInfo && <ImportInfoPanel q={q} />}

              {q.notes && (
                <section className="panel">
                  <h2>Note personali</h2>
                  <p className="preserve">{q.notes}</p>
                </section>
              )}
            </article>
          </>
        )
      }}
    </LoadState>
  )
}

/** Provenienza di una domanda importata: file, posizione, affidabilità dell'estrazione e risposta trovata. */
function ImportInfoPanel({ q }: { q: Question }) {
  const info = q.importInfo!
  const current =
    q.kind === 'open'
      ? q.originalAnswerText.trim()
      : q.options
          .filter((o) => o.isOriginalCorrect)
          .map((o) => optionLetter(o.position))
          .join(', ')
  const changed = current !== info.extractedAnswer.trim()
  const level = info.confidence === null ? null : info.confidence >= 0.8 ? 'alta' : info.confidence >= 0.5 ? 'media' : 'bassa'
  return (
    <section className="panel">
      <h2>Provenienza</h2>
      <dl className="kv">
        <dt>File</dt>
        <dd>{info.fileName || 'non più disponibile'}</dd>
        {info.ref && (
          <>
            <dt>Posizione</dt>
            <dd>{info.ref}</dd>
          </>
        )}
        {level && (
          <>
            <dt>Affidabilità della lettura</dt>
            <dd>
              {level} ({Math.round(info.confidence! * 100)}%)
            </dd>
          </>
        )}
        <dt>Risposta trovata nel documento</dt>
        <dd className={q.kind === 'open' ? 'preserve' : undefined}>{info.extractedAnswer || 'nessuna'}</dd>
      </dl>
      {changed && (
        <p className="muted small">La risposta originale è stata corretta a mano rispetto a quella trovata nel documento.</p>
      )}
      <p className="muted small">L’affidabilità riguarda la lettura del file, non la correttezza della risposta.</p>
    </section>
  )
}
