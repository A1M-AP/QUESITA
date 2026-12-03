/**
 * Sezione Panieri, separata da corsi e materie: tutti i panieri (anche quelli senza corso
 * o senza materia), raggruppati per dove si trovano, con progressi e azioni rapide.
 */
import { useMemo, useState, type FormEvent } from 'react'
import type { Paniere, PaniereWithPath } from '../../../core/model'
import { call, errorMessage, fieldErrors } from '../api'
import { ExportMenu } from '../components/export'
import { Icon, IconBadge } from '../components/icons'
import { EmptyState, Field, LoadState, Modal, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav, type Route } from '../nav'

type Crumb = { label: string; onClick: () => void }

/** "Corso › Materia" del paniere, oppure "" se è un paniere libero. */
export const paniereWhere = (p: { courseName: string; subjectName: string }) => [p.courseName, p.subjectName].filter(Boolean).join(' › ')

/** Corso e materia di un paniere (entrambi facoltativi). */
export async function loadPaniereContext(paniere: Paniere) {
  const subject = paniere.subjectId ? await call('getSubject', paniere.subjectId) : null
  const course = paniere.courseId ? await call('getCourse', paniere.courseId) : null
  return { subject, course }
}

/** Briciole di pane fino al paniere: Corso › Materia › Paniere, oppure Panieri › Paniere. */
export function paniereCrumbs(
  nav: (r: Route) => void,
  ctx: { course: { id: string; name: string } | null; subject: { id: string; name: string } | null; paniere?: Paniere },
  withPaniere = true
): Crumb[] {
  const out: Crumb[] = []
  if (ctx.course) out.push({ label: ctx.course.name, onClick: () => nav({ page: 'course', id: ctx.course!.id }) })
  if (ctx.subject) out.push({ label: ctx.subject.name, onClick: () => nav({ page: 'subject', id: ctx.subject!.id }) })
  if (out.length === 0) out.push({ label: 'Panieri', onClick: () => nav({ page: 'panieri' }) })
  if (withPaniere && ctx.paniere) out.push({ label: ctx.paniere.name, onClick: () => nav({ page: 'paniere', id: ctx.paniere!.id }) })
  return out
}

/** Crea o modifica un paniere: nome, descrizione e, se si vuole, corso e materia. */
export function PaniereModal({
  open,
  paniere,
  initialCourse = '',
  initialSubject = '',
  onClose,
  onSaved
}: {
  open: boolean
  paniere?: Paniere
  initialCourse?: string
  initialSubject?: string
  onClose: () => void
  onSaved: (p: Paniere) => void
}) {
  const courses = useLoad(() => call('listCourses'), [])
  const [courseId, setCourseId] = useState(paniere?.courseId ?? initialCourse)
  const [subjectId, setSubjectId] = useState(paniere?.subjectId ?? initialSubject)
  const subjects = useLoad(async () => (courseId ? call('listSubjects', courseId) : []), [courseId])
  const [name, setName] = useState(paniere?.name ?? '')
  const [description, setDescription] = useState(paniere?.description ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const input = { name, description, courseId: courseId || null, subjectId: subjectId || null }
      const p = paniere ? await call('updatePaniere', paniere.id, input) : await call('createPaniere', input)
      onSaved(p)
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={paniere ? 'Modifica paniere' : 'Nuovo paniere'} open={open} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Field label="Nome del paniere" error={errors.name}>
          {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />}
        </Field>
        <div className="form-row">
          <Field label="Corso (facoltativo)" error={errors.courseId}>
            {(p) => (
              <select
                {...p}
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value)
                  setSubjectId('')
                }}
              >
                <option value="">Nessuno</option>
                {courses.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Materia (facoltativa)" error={errors.subjectId}>
            {(p) => (
              <select {...p} value={subjectId} disabled={!courseId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">Nessuna</option>
                {subjects.data?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <p className="hint">Puoi lasciare il paniere da solo e collegarlo a un corso o a una materia quando vuoi.</p>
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
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Icon name="save" />
            {busy ? 'Salvataggio…' : paniere ? 'Salva' : 'Crea paniere'}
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

type Progress = Awaited<ReturnType<typeof call<'quizProgress'>>>

/** Griglia di schede paniere con progressi e azioni rapide (usata qui e nella pagina del corso). */
export function PaniereGrid({ panieri, progress, showWhere = false }: { panieri: PaniereWithPath[]; progress: Progress | null; showWhere?: boolean }) {
  const nav = useNav()
  const toast = useToast()
  const byId = new Map((progress?.byPaniere ?? []).map((b) => [b.paniereId, b]))
  const quiz = async (paniereId: string) => {
    try {
      const v = await call('quizCreate', { kind: 'practice', paniereIds: [paniereId], count: 20 })
      nav({ page: 'quiz-session', id: v.session.id })
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <ul className="paniere-grid">
      {panieri.map((p) => {
        const pr = byId.get(p.id)
        const where = paniereWhere(p)
        return (
          <li key={p.id} className="card paniere-card">
            <button className="paniere-card-head" onClick={() => nav({ page: 'paniere', id: p.id })} title={where ? `${p.name} · ${where}` : p.name}>
              <IconBadge name="layers" tone="violet" />
              <span className="min0">
                <span className="card-title clamp-2">{p.name}</span>
                <span className="cell-sub truncate">
                  {plural(p.questionCount, 'domanda', 'domande')}
                  {showWhere && ` · ${p.subjectName || 'senza materia'}`}
                </span>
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
  )
}

export function PanieriPage({ subjectId: initialSubject }: { subjectId?: string }) {
  const nav = useNav()
  const toast = useToast()
  const data = useLoad(async () => ({ panieri: await call('listAllPanieri'), progress: await call('quizProgress') }), [])
  const [filter, setFilter] = useState(initialSubject ? `s:${initialSubject}` : '')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  /** Gruppi: panieri liberi, poi per corso › materia (o solo corso). */
  const groups = useMemo(() => {
    const out = new Map<string, { key: string; title: string; sub: string; route: Route | null; items: PaniereWithPath[] }>()
    for (const p of data.data?.panieri ?? []) {
      const key = p.subjectId ? `s:${p.subjectId}` : p.courseId ? `c:${p.courseId}` : 'free'
      if (!out.has(key)) {
        out.set(key, {
          key,
          title: p.subjectName || p.courseName || 'Panieri liberi',
          sub: p.subjectId ? p.courseName : p.courseId ? 'Nel corso, senza materia' : 'Senza corso né materia',
          route: p.subjectId ? { page: 'subject', id: p.subjectId } : p.courseId ? { page: 'course', id: p.courseId } : null,
          items: []
        })
      }
      out.get(key)!.items.push(p)
    }
    return [...out.values()]
  }, [data.data])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return groups
      .filter((g) => !filter || g.key === filter)
      .map((g) => ({ ...g, items: g.items.filter((p) => !q || p.name.toLowerCase().includes(q)) }))
      .filter((g) => g.items.length > 0)
  }, [groups, filter, query])

  return (
    <>
      <PageHeader
        title="Panieri"
        subtitle="Tutti i panieri di domande. Un paniere può stare in una materia, in un corso o da solo."
        icon="layers"
        tone="violet"
        help="domande"
        actions={
          <>
            {!!data.data?.panieri.length && <ExportMenu label="Esporta tutte" />}
            <button className="btn" onClick={() => nav({ page: 'import' })}>
              <Icon name="upload" />
              Importa da file
            </button>
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" />
              Nuovo paniere
            </button>
          </>
        }
      />
      <LoadState state={data}>
        {({ panieri, progress }) => {
          if (panieri.length === 0) {
            return (
              <EmptyState
                icon="layers"
                title="Nessun paniere ancora"
                text="Importa un file PDF o CSV di domande: non serve creare prima corsi o materie."
                action={
                  <div className="actions">
                    <button className="btn btn-primary" onClick={() => nav({ page: 'import' })}>
                      <Icon name="upload" />
                      Importa un file
                    </button>
                    <button className="btn" onClick={() => setCreating(true)}>
                      <Icon name="plus" />
                      Crea un paniere vuoto
                    </button>
                  </div>
                }
              />
            )
          }
          return (
            <>
              <div className="toolbar">
                <div className="field">
                  <label htmlFor="pan-subject">Dove</label>
                  <select id="pan-subject" value={filter} onChange={(e) => setFilter(e.target.value)}>
                    <option value="">Ovunque ({plural(panieri.length, 'paniere', 'panieri')})</option>
                    {groups.map((g) => (
                      <option key={g.key} value={g.key}>
                        {g.key.startsWith('s:') ? `${g.sub} › ${g.title}` : g.title} ({g.items.length})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field field-grow">
                  <label htmlFor="pan-search">Cerca</label>
                  <input id="pan-search" type="search" placeholder="Nome del paniere" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
              </div>
              {visible.length === 0 ? (
                <p className="muted">Nessun paniere con questi filtri.</p>
              ) : (
                visible.map((g) => (
                  <section key={g.key} className="paniere-group" aria-label={g.title}>
                    <h2 className="group-title">
                      {g.route ? (
                        <button className="link" onClick={() => nav(g.route!)} title="Apri">
                          <Icon name={g.key.startsWith('s:') ? 'book' : 'course'} size={16} />
                          <span className="truncate">{g.title}</span>
                        </button>
                      ) : (
                        <span className="group-title-plain">
                          <Icon name="layers" size={16} />
                          {g.title}
                        </span>
                      )}
                      <span className="muted small truncate">{g.sub}</span>
                    </h2>
                    <PaniereGrid panieri={g.items} progress={progress} />
                  </section>
                ))
              )}
            </>
          )
        }}
      </LoadState>
      {creating && (
        <PaniereModal
          open
          initialSubject={filter.startsWith('s:') ? filter.slice(2) : ''}
          initialCourse={
            filter.startsWith('s:')
              ? (data.data?.panieri.find((p) => p.subjectId === filter.slice(2))?.courseId ?? '')
              : filter.startsWith('c:')
                ? filter.slice(2)
                : ''
          }
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            toast('Paniere creato')
            nav({ page: 'paniere', id: p.id })
          }}
        />
      )}
    </>
  )
}
