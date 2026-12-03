/**
 * Sezione Panieri, separata da corsi e materie: tutti i panieri raggruppati per materia,
 * con progressi dei quiz e azioni rapide (apri, quiz, lettura, importa).
 */
import { useMemo, useState, type FormEvent } from 'react'
import { call, errorMessage, fieldErrors } from '../api'
import { Icon, IconBadge } from '../components/icons'
import { EmptyState, Field, LoadState, Modal, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'

type SubjectRow = Awaited<ReturnType<typeof call<'dashboardSubjects'>>>[number]

function NewPaniereModal({ subjects, initialSubject, onClose }: { subjects: SubjectRow[]; initialSubject: string; onClose: () => void }) {
  const nav = useNav()
  const toast = useToast()
  const [subjectId, setSubjectId] = useState(initialSubject || subjects[0]?.id || '')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const p = await call('createPaniere', { subjectId, name, description })
      toast('Paniere creato')
      nav({ page: 'paniere', id: p.id })
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Nuovo paniere" open onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Materia" error={errors.subjectId}>
          {(p) => (
            <select {...p} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.courseName} › {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Nome del paniere" error={errors.name}>
          {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />}
        </Field>
        <Field label="Descrizione (facoltativa)" error={errors.description}>
          {(p) => <textarea {...p} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        {error && !Object.keys(errors).length && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            <Icon name="close" />
            Annulla
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !subjectId}>
            <Icon name="save" />
            {busy ? 'Salvataggio…' : 'Crea paniere'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Barra dei progressi: affrontate e giuste l'ultima volta, sul totale delle domande con risposta. */
export function ProgressBar({ eligible, seen, correct }: { eligible: number; seen: number; correct: number }) {
  if (eligible === 0) return <p className="muted small">Nessuna domanda con risposta per i quiz.</p>
  const pctSeen = Math.round((seen / eligible) * 100)
  return (
    <div className="pbar" title={`${seen} affrontate su ${eligible}, ${correct} giuste l’ultima volta`}>
      <div className="pbar-track">
        <div className="pbar-seen" style={{ width: `${(seen / eligible) * 100}%` }} />
        <div className="pbar-ok" style={{ width: `${(correct / eligible) * 100}%` }} />
      </div>
      <span className="muted small nowrap">{pctSeen}% affrontate</span>
    </div>
  )
}

export function PanieriPage({ subjectId: initialSubject }: { subjectId?: string }) {
  const nav = useNav()
  const toast = useToast()
  const data = useLoad(async () => ({ subjects: await call('dashboardSubjects'), progress: await call('quizProgress') }), [])
  const [filter, setFilter] = useState(initialSubject ?? '')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const quiz = async (paniereId: string) => {
    try {
      const v = await call('quizCreate', { kind: 'practice', paniereIds: [paniereId], count: 20 })
      nav({ page: 'quiz-session', id: v.session.id })
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const groups = useMemo(() => {
    const list = data.data?.subjects ?? []
    const q = query.trim().toLowerCase()
    return list
      .filter((s) => !filter || s.id === filter)
      .map((s) => ({ ...s, panieri: s.panieri.filter((p) => !q || p.name.toLowerCase().includes(q)) }))
      .filter((s) => s.panieri.length > 0 || (!q && filter === s.id))
  }, [data.data, filter, query])

  return (
    <>
      <PageHeader
        title="Panieri"
        subtitle="Tutti i panieri di domande, raggruppati per materia."
        icon="layers"
        tone="violet"
        help="domande"
        actions={
          <button className="btn btn-primary" disabled={!data.data?.subjects.length} onClick={() => setCreating(true)}>
            <Icon name="plus" />
            Nuovo paniere
          </button>
        }
      />
      <LoadState state={data}>
        {({ subjects, progress }) => {
          const byId = new Map(progress.byPaniere.map((b) => [b.paniereId, b]))
          const total = subjects.reduce((n, s) => n + s.panieri.length, 0)
          if (subjects.length === 0) {
            return (
              <EmptyState
                icon="layers"
                title="Prima crea una materia"
                text="Ogni paniere appartiene a una materia. Crea un corso e una materia, poi torna qui."
                action={
                  <button className="btn btn-primary" onClick={() => nav({ page: 'courses' })}>
                    <Icon name="course" />
                    Vai a Corsi e materie
                  </button>
                }
              />
            )
          }
          return (
            <>
              <div className="toolbar">
                <div className="field">
                  <label htmlFor="pan-subject">Materia</label>
                  <select id="pan-subject" value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">Tutte le materie ({plural(total, 'paniere', 'panieri')})</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.courseName} › {s.name} ({s.panieri.length})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field field-grow">
                  <label htmlFor="pan-search">Cerca</label>
                  <input id="pan-search" type="search" placeholder="Nome del paniere" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </div>
              {groups.length === 0 ? (
                <p className="muted">{total === 0 ? 'Nessun paniere ancora: creane uno con “Nuovo paniere”.' : 'Nessun paniere con questi filtri.'}</p>
              ) : (
                groups.map((s) => (
                  <section key={s.id} className="paniere-group" aria-label={`${s.courseName} › ${s.name}`}>
                    <h2 className="group-title">
                      <button className="link" onClick={() => nav({ page: 'subject', id: s.id })} title="Apri la materia">
                        <Icon name="book" size={16} />
                        <span className="truncate">{s.name}</span>
                      </button>
                      <span className="muted small truncate">{s.courseName}</span>
                    </h2>
                    {s.panieri.length === 0 ? (
                      <p className="muted small">Nessun paniere in questa materia.</p>
                    ) : (
                      <ul className="paniere-grid">
                        {s.panieri.map((p) => {
                          const pr = byId.get(p.id)
                          return (
                            <li key={p.id} className="card paniere-card">
                              <button className="paniere-card-head" onClick={() => nav({ page: 'paniere', id: p.id })} title={p.name}>
                                <IconBadge name="layers" tone="violet" />
                                <span className="min0">
                                  <span className="card-title clamp-2">{p.name}</span>
                                  <span className="cell-sub">{plural(p.questionCount, 'domanda', 'domande')}</span>
                                </span>
                              </button>
                              <ProgressBar eligible={pr?.eligible ?? 0} seen={pr?.seen ?? 0} correct={pr?.lastCorrect ?? 0} />
                              <div className="paniere-actions">
                                <button className="btn btn-small" disabled={!pr?.eligible} onClick={() => void quiz(p.id)}>
                                  <Icon name="play" size={15} />
                                  Quiz
                                </button>
                                <button className="btn btn-small" disabled={!pr?.eligible} onClick={() => nav({ page: 'study', paniereId: p.id })}>
                                  <Icon name="bookCheck" size={15} />
                                  Leggi
                                </button>
                                <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'import', paniereId: p.id })}>
                                  <Icon name="upload" size={15} />
                                  Importa
                                </button>
                              </div>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </section>
                ))
              )}
              {creating && <NewPaniereModal subjects={subjects} initialSubject={filter} onClose={() => setCreating(false)} />}
            </>
          )
        }}
      </LoadState>
    </>
  )
}
