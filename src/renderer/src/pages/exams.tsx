/**
 * Esami e calendario: sezione dedicata agli appelli e calendario mensile (stile iOS)
 * da cui aggiungere, modificare ed eliminare gli esami.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import type { ExamWithPath } from '../../../shared/api'
import { call, errorMessage, fieldErrors } from '../api'
import { Icon, IconBadge } from '../components/icons'
import { ConfirmDialog, EmptyState, Field, LoadState, Modal, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'

type SubjectRow = Awaited<ReturnType<typeof call<'dashboardSubjects'>>>[number]

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre']
const WEEKDAYS = ['L', 'M', 'M', 'G', 'V', 'S', 'D']
const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const todayIso = () => isoDay(new Date())
const parseDay = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`)
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Giorni di calendario da oggi (negativi se la data è passata). */
export function daysFromToday(iso: string): number {
  const t = parseDay(todayIso())
  return Math.round((parseDay(iso).getTime() - t.getTime()) / 86_400_000)
}

export function countdownText(days: number): string {
  if (days === 0) return 'Oggi'
  if (days === 1) return 'Domani'
  if (days === -1) return 'Ieri'
  return days > 0 ? `Tra ${days} giorni` : `${-days} giorni fa`
}

/** Colore stabile per materia, per riconoscerla a colpo d'occhio nel calendario. */
const PALETTE = ['#4f46e5', '#0d9488', '#d97706', '#db2777', '#2563eb', '#7c3aed', '#059669', '#dc2626']
export function subjectColor(id: string): string {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return PALETTE[h % PALETTE.length]!
}

function DateTile({ iso }: { iso: string | null }) {
  if (!iso) {
    return (
      <span className="date-tile date-tile-empty" aria-hidden="true">
        <Icon name="calendar" size={20} />
      </span>
    )
  }
  const d = parseDay(iso)
  return (
    <span className="date-tile" aria-hidden="true">
      <span className="date-tile-month">{MONTHS[d.getMonth()]!.slice(0, 3)}</span>
      <span className="date-tile-day">{d.getDate()}</span>
    </span>
  )
}

/** Finestra per creare o modificare un esame, con la scelta della materia. */
export function ExamDialog({
  subjects,
  initial,
  defaultDate,
  onClose,
  onSaved
}: {
  subjects: SubjectRow[]
  initial?: ExamWithPath
  defaultDate?: string
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const [subjectId, setSubjectId] = useState(initial?.subjectId ?? subjects[0]?.id ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [date, setDate] = useState(initial?.date ?? defaultDate ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setErrors({})
    try {
      const v = { subjectId, name, date: date || null, notes }
      if (initial) await call('updateExam', initial.id, v)
      else await call('createExam', v)
      toast(initial ? 'Esame aggiornato' : 'Esame aggiunto')
      onSaved()
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={initial ? 'Modifica esame' : 'Nuovo esame'} open onClose={onClose}>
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
        <Field label="Nome dell’esame o appello" error={errors.name} hint="Ad esempio: Appello di gennaio">
          {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />}
        </Field>
        <Field label="Data" error={errors.date} hint="Facoltativa: senza data l’esame non compare nel calendario.">
          {(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Note (facoltative)" error={errors.notes} hint="Aula, orario, modalità, argomenti…">
          {(p) => <textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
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
            {busy ? 'Salvataggio…' : 'Salva'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function useExamData() {
  return useLoad(async () => ({ exams: await call('examsAll'), subjects: await call('dashboardSubjects') }), [])
}

function ExamRow({ e, onEdit, onDelete }: { e: ExamWithPath; onEdit: () => void; onDelete: () => void }) {
  const nav = useNav()
  const days = e.date ? daysFromToday(e.date) : null
  return (
    <li className="exam-row card" style={{ ['--subject' as string]: subjectColor(e.subjectId) }}>
      <DateTile iso={e.date} />
      <div className="exam-main min0">
        <span className="card-title clamp-2" title={e.name}>
          {e.name}
        </span>
        <button className="link small truncate" onClick={() => nav({ page: 'subject', id: e.subjectId })} title={`${e.courseName} › ${e.subjectName}`}>
          <span className="subject-dot" aria-hidden="true" />
          {e.subjectName} · {e.courseName}
        </button>
        {e.notes && <p className="muted small clamp-2 exam-notes">{e.notes}</p>}
      </div>
      <div className="exam-side">
        {days !== null && (
          <span className={`pill ${days < 0 ? 'pill-muted' : days <= 7 ? 'pill-warn' : 'pill-accent'}`}>
            <Icon name="countdown" size={13} />
            {countdownText(days)}
          </span>
        )}
        <span className="exam-actions">
          {e.date && (
            <button className="btn btn-small btn-ghost btn-icon" title="Mostra nel calendario" aria-label="Mostra nel calendario" onClick={() => nav({ page: 'calendar', date: e.date! })}>
              <Icon name="calendar" />
            </button>
          )}
          <button className="btn btn-small btn-ghost btn-icon" title="Modifica" aria-label={`Modifica ${e.name}`} onClick={onEdit}>
            <Icon name="edit" />
          </button>
          <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" title="Elimina" aria-label={`Elimina ${e.name}`} onClick={onDelete}>
            <Icon name="trash" />
          </button>
        </span>
      </div>
    </li>
  )
}

/** Gestisce le finestre di modifica ed eliminazione comuni a Esami e Calendario. */
function useExamActions(reload: () => void) {
  const toast = useToast()
  const [editing, setEditing] = useState<{ exam?: ExamWithPath; date?: string } | null>(null)
  const [deleting, setDeleting] = useState<ExamWithPath | null>(null)
  const dialogs = (subjects: SubjectRow[]) => (
    <>
      {editing && (
        <ExamDialog
          subjects={subjects}
          initial={editing.exam}
          defaultDate={editing.date}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            reload()
          }}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title="Eliminare l’esame?"
        danger
        confirmLabel="Elimina"
        message={<p>“{deleting?.name}” verrà eliminato. Domande e panieri della materia non vengono toccati.</p>}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          await call('deleteExam', deleting!.id)
          setDeleting(null)
          toast('Esame eliminato')
          reload()
        }}
      />
    </>
  )
  return { add: (date?: string) => setEditing({ date }), edit: (exam: ExamWithPath) => setEditing({ exam }), remove: setDeleting, dialogs }
}

export function ExamsPage() {
  const nav = useNav()
  const data = useExamData()
  const actions = useExamActions(data.reload)
  const [tab, setTab] = useState<'upcoming' | 'past' | 'nodate'>('upcoming')
  const [subject, setSubject] = useState('')

  return (
    <>
      <PageHeader
        title="Esami"
        subtitle="Tutti gli appelli delle tue materie, con il conto alla rovescia."
        icon="exam"
        tone="warn"
        actions={
          <>
            <button className="btn" onClick={() => nav({ page: 'calendar' })}>
              <Icon name="calendar" />
              Calendario
            </button>
            <button className="btn btn-primary" disabled={!data.data?.subjects.length} onClick={() => actions.add()}>
              <Icon name="plus" />
              Nuovo esame
            </button>
          </>
        }
      />
      <LoadState state={data}>
        {({ exams, subjects }) => {
          if (subjects.length === 0) {
            return <EmptyState icon="exam" title="Prima crea una materia" text="Ogni esame appartiene a una materia: crea un corso e una materia, poi torna qui." />
          }
          const today = todayIso()
          const filtered = exams.filter((e) => !subject || e.subjectId === subject)
          const groups = {
            upcoming: filtered.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!)),
            past: filtered.filter((e) => e.date && e.date < today).sort((a, b) => b.date!.localeCompare(a.date!)),
            nodate: filtered.filter((e) => !e.date)
          }
          const next = groups.upcoming[0]
          const nextDays = next ? daysFromToday(next.date!) : null
          const list = groups[tab]
          return (
            <>
              {next && nextDays !== null && (
                <section className="next-exam" aria-label="Prossimo esame" style={{ ['--subject' as string]: subjectColor(next.subjectId) }}>
                  <div className="next-exam-count">
                    <span className="next-exam-num">{nextDays}</span>
                    <span>{nextDays === 1 ? 'giorno' : 'giorni'}</span>
                  </div>
                  <div className="min0">
                    <p className="eyebrow">Prossimo esame</p>
                    <h2 className="clamp-2">{next.name}</h2>
                    <p className="muted">
                      {next.subjectName} · {cap(parseDay(next.date!).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }))}
                    </p>
                  </div>
                </section>
              )}
              <div className="toolbar exams-toolbar">
                <div className="segmented" role="tablist" aria-label="Quali esami">
                  {(
                    [
                      ['upcoming', 'In programma'],
                      ['past', 'Passati'],
                      ['nodate', 'Senza data']
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                      {label} <span className="segmented-count">{groups[k].length}</span>
                    </button>
                  ))}
                </div>
                <select aria-label="Materia" value={subject} onChange={(e) => setSubject(e.target.value)}>
                  <option value="">Tutte le materie</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.courseName} › {s.name}
                    </option>
                  ))}
                </select>
              </div>
              {list.length === 0 ? (
                <div className="empty-inline">
                  <IconBadge name="exam" tone="muted" />
                  <p className="muted">
                    {tab === 'upcoming' ? 'Nessun esame in programma.' : tab === 'past' ? 'Nessun esame passato.' : 'Tutti gli esami hanno una data.'}
                  </p>
                  {tab === 'upcoming' && (
                    <button className="btn btn-small" onClick={() => actions.add()}>
                      <Icon name="plus" size={15} />
                      Aggiungi un esame
                    </button>
                  )}
                </div>
              ) : (
                <ul className="exam-list">
                  {list.map((e) => (
                    <ExamRow key={e.id} e={e} onEdit={() => actions.edit(e)} onDelete={() => actions.remove(e)} />
                  ))}
                </ul>
              )}
              {actions.dialogs(subjects)}
            </>
          )
        }}
      </LoadState>
    </>
  )
}

/** Celle del mese: settimane da lunedì a domenica, con i giorni dei mesi vicini per completare la griglia. */
function monthCells(year: number, month: number): Date[] {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  const start = new Date(year, month, 1 - offset)
  const weeks = Math.ceil((offset + new Date(year, month + 1, 0).getDate()) / 7)
  return Array.from({ length: weeks * 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
}

export function CalendarPage({ date }: { date?: string }) {
  const data = useExamData()
  const actions = useExamActions(data.reload)
  const [selected, setSelected] = useState(date ?? todayIso())
  const [view, setView] = useState(() => {
    const d = parseDay(date ?? todayIso())
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const move = (delta: number) => setView((v) => {
    const d = new Date(v.y, v.m + delta, 1)
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const goToday = () => {
    const t = new Date()
    setView({ y: t.getFullYear(), m: t.getMonth() })
    setSelected(todayIso())
  }
  // Frecce della tastiera: giorno precedente o successivo; Pagina su/giù: mese.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      if (document.querySelector('dialog[open]')) return
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key]
      if (step) {
        e.preventDefault()
        const d = parseDay(selected)
        d.setDate(d.getDate() + step)
        setSelected(isoDay(d))
        setView({ y: d.getFullYear(), m: d.getMonth() })
      } else if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault()
        move(e.key === 'PageUp' ? -1 : 1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  const cells = useMemo(() => monthCells(view.y, view.m), [view])
  const today = todayIso()

  return (
    <>
      <PageHeader
        title="Calendario"
        subtitle="Gli esami giorno per giorno. Scegli un giorno per vedere, aggiungere o togliere esami."
        icon="calendar"
        tone="danger"
        actions={
          <button className="btn btn-primary" disabled={!data.data?.subjects.length} onClick={() => actions.add(selected)}>
            <Icon name="calendarAdd" />
            Nuovo esame
          </button>
        }
      />
      <LoadState state={data}>
        {({ exams, subjects }) => {
          const byDay = new Map<string, ExamWithPath[]>()
          for (const e of exams) if (e.date) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e])
          const dayExams = byDay.get(selected) ?? []
          const monthCount = exams.filter((e) => e.date && parseDay(e.date).getMonth() === view.m && parseDay(e.date).getFullYear() === view.y).length
          const upcoming = exams.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!)).slice(0, 5)
          const sel = parseDay(selected)
          return (
            <div className="calendar-layout">
              <section className="panel ios-cal" aria-label="Calendario mensile">
                <div className="ios-cal-head">
                  <h2>
                    <span className="ios-cal-month">{cap(MONTHS[view.m]!)}</span> <span className="ios-cal-year">{view.y}</span>
                  </h2>
                  <span className="muted small">{plural(monthCount, 'esame', 'esami')}</span>
                  <span className="ios-cal-nav">
                    <button className="btn btn-small btn-ghost" onClick={goToday}>
                      Oggi
                    </button>
                    <button className="btn btn-small btn-ghost btn-icon" aria-label="Mese precedente" onClick={() => move(-1)}>
                      <Icon name="prev" />
                    </button>
                    <button className="btn btn-small btn-ghost btn-icon" aria-label="Mese successivo" onClick={() => move(1)}>
                      <Icon name="forward" />
                    </button>
                  </span>
                </div>
                <div className="ios-cal-grid" role="grid" key={`${view.y}-${view.m}`}>
                  {WEEKDAYS.map((w, i) => (
                    <span key={i} className={`ios-cal-wd${i >= 5 ? ' weekend' : ''}`} aria-hidden="true">
                      {w}
                    </span>
                  ))}
                  {cells.map((d) => {
                    const iso = isoDay(d)
                    const list = byDay.get(iso) ?? []
                    const outside = d.getMonth() !== view.m
                    return (
                      <button
                        key={iso}
                        role="gridcell"
                        aria-selected={iso === selected}
                        aria-label={`${d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${list.length ? `, ${plural(list.length, 'esame', 'esami')}` : ''}`}
                        className={`ios-day${outside ? ' outside' : ''}${iso === today ? ' today' : ''}${iso === selected ? ' selected' : ''}${(d.getDay() + 6) % 7 >= 5 ? ' weekend' : ''}`}
                        onClick={() => {
                          setSelected(iso)
                          if (outside) setView({ y: d.getFullYear(), m: d.getMonth() })
                        }}
                        onDoubleClick={() => subjects.length && actions.add(iso)}
                      >
                        <span className="ios-day-num">{d.getDate()}</span>
                        <span className="ios-day-dots">
                          {list.slice(0, 3).map((e) => (
                            <span key={e.id} className="ios-dot" style={{ background: subjectColor(e.subjectId) }} />
                          ))}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="muted small ios-cal-hint">Doppio clic su un giorno per aggiungere un esame. Frecce per cambiare giorno.</p>
              </section>

              <aside className="calendar-side">
                <section className="panel day-panel" aria-label="Esami del giorno">
                  <div className="day-panel-head">
                    <div>
                      <p className="eyebrow">{selected === today ? 'Oggi' : cap(sel.toLocaleDateString('it-IT', { weekday: 'long' }))}</p>
                      <h2>{sel.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
                    </div>
                    <button className="btn btn-small" disabled={!subjects.length} onClick={() => actions.add(selected)}>
                      <Icon name="plus" size={15} />
                      Aggiungi
                    </button>
                  </div>
                  {dayExams.length === 0 ? (
                    <p className="muted small">Nessun esame in questo giorno.</p>
                  ) : (
                    <ul className="day-events">
                      {dayExams.map((e) => (
                        <li key={e.id} className="day-event" style={{ ['--subject' as string]: subjectColor(e.subjectId) }}>
                          <div className="min0">
                            <strong className="clamp-2">{e.name}</strong>
                            <span className="muted small truncate">
                              {e.subjectName} · {e.courseName}
                            </span>
                            {e.notes && <span className="muted small clamp-2">{e.notes}</span>}
                          </div>
                          <span className="exam-actions">
                            <button className="btn btn-small btn-ghost btn-icon" aria-label={`Modifica ${e.name}`} title="Modifica" onClick={() => actions.edit(e)}>
                              <Icon name="edit" />
                            </button>
                            <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" aria-label={`Elimina ${e.name}`} title="Elimina" onClick={() => actions.remove(e)}>
                              <Icon name="trash" />
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section className="panel" aria-label="Prossimi esami">
                  <p className="eyebrow">In arrivo</p>
                  {upcoming.length === 0 ? (
                    <p className="muted small">Nessun esame in programma.</p>
                  ) : (
                    <ul className="upcoming-mini">
                      {upcoming.map((e) => {
                        const d = daysFromToday(e.date!)
                        return (
                          <li key={e.id}>
                            <button
                              className="upcoming-mini-btn"
                              onClick={() => {
                                setSelected(e.date!)
                                const p = parseDay(e.date!)
                                setView({ y: p.getFullYear(), m: p.getMonth() })
                              }}
                            >
                              <span className="ios-dot" style={{ background: subjectColor(e.subjectId) }} />
                              <span className="min0 truncate">{e.name}</span>
                              <span className="muted small nowrap">{countdownText(d)}</span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </section>
              </aside>
              {actions.dialogs(subjects)}
            </div>
          )
        }}
      </LoadState>
    </>
  )
}
