/**
 * Esami e calendario: sezione dedicata agli appelli e calendario mensile (stile iOS) che fa
 * da agenda personale: esami, webinar, lezioni, scadenze e altri impegni.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AGENDA_KIND_LABEL,
  AGENDA_KINDS,
  RECURRENCE_LABEL,
  RECURRENCES,
  REMINDER_CHOICES,
  type AgendaEvent,
  type AgendaKind,
  type Recurrence
} from '../../../core/model'
import type { ExamWithPath } from '../../../shared/api'
import { call, errorMessage, fieldErrors } from '../api'
import { Icon, IconBadge, type IconName } from '../components/icons'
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

// ---------------------------------------------------------------------------
// Agenda personale: webinar, lezioni, scadenze e altri impegni
// ---------------------------------------------------------------------------

export const KIND_STYLE: Record<AgendaKind, { color: string; icon: IconName }> = {
  webinar: { color: '#2563eb', icon: 'webinar' },
  lezione: { color: '#0d9488', icon: 'lesson' },
  studio: { color: '#059669', icon: 'book' },
  scadenza: { color: '#dc2626', icon: 'flag' },
  appuntamento: { color: '#d97706', icon: 'clock' },
  altro: { color: '#64748b', icon: 'calendar' }
}

export function reminderText(m: number): string {
  if (m === 0) return 'All’inizio'
  if (m < 60) return `${m} minuti prima`
  if (m === 60) return '1 ora prima'
  if (m < 1440) return `${m / 60} ore prima`
  return m === 1440 ? '1 giorno prima' : `${Math.round(m / 1440)} giorni prima`
}

export const timeText = (e: Pick<AgendaEvent, 'startTime' | 'endTime'>) =>
  e.startTime ? (e.endTime ? `${e.startTime}–${e.endTime}` : e.startTime) : 'Tutto il giorno'

/** Un luogo che è un link https si apre nel browser; il resto è testo. */
export function Place({ text }: { text: string }) {
  if (!text) return null
  const url = /^https:\/\/\S+$/i.test(text.trim()) ? text.trim() : null
  return url ? (
    <a className="link small truncate" href={url} target="_blank" rel="noreferrer" title={url}>
      <Icon name="link" size={13} />
      Apri il link
    </a>
  ) : (
    <span className="muted small truncate" title={text}>
      <Icon name="place" size={13} /> {text}
    </span>
  )
}

/** Finestra per creare o modificare un impegno dell'agenda. */
export function EventDialog({
  subjects,
  initial,
  defaultDate,
  onClose,
  onSaved
}: {
  subjects: SubjectRow[]
  initial?: AgendaEvent
  defaultDate?: string
  onClose: () => void
  onSaved: () => void
}) {
  const toast = useToast()
  const [title, setTitle] = useState(initial?.title ?? '')
  const [kind, setKind] = useState<AgendaKind>(initial?.kind ?? 'webinar')
  // Per una ripetizione si modifica tutta la serie, a partire dal primo giorno.
  const [date, setDate] = useState(initial?.seriesDate ?? initial?.date ?? defaultDate ?? todayIso())
  const [recurrence, setRecurrence] = useState<Recurrence>(initial?.recurrence ?? 'none')
  const [until, setUntil] = useState(initial?.recurrenceUntil ?? '')
  const [reminder, setReminder] = useState<string>(initial?.reminderMinutes == null ? '' : String(initial.reminderMinutes))
  const [allDay, setAllDay] = useState(initial ? !initial.startTime : false)
  const [start, setStart] = useState(initial?.startTime ?? '15:00')
  const [end, setEnd] = useState(initial?.endTime ?? '')
  const [location, setLocation] = useState(initial?.location ?? '')
  const [subjectId, setSubjectId] = useState(initial?.subjectId ?? '')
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
      const v = {
        title,
        kind,
        date,
        startTime: allDay || !start ? null : start,
        endTime: allDay || !end ? null : end,
        location,
        notes,
        subjectId: subjectId || null,
        recurrence,
        recurrenceUntil: recurrence === 'none' || !until ? null : until,
        reminderMinutes: reminder === '' ? null : Number(reminder)
      }
      if (initial) await call('updateAgendaEvent', initial.id, v)
      else await call('createAgendaEvent', v)
      toast(initial ? 'Impegno aggiornato' : 'Impegno aggiunto')
      onSaved()
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={initial ? 'Modifica impegno' : 'Nuovo impegno'} open onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="kind-picker" role="radiogroup" aria-label="Tipo di impegno">
          {AGENDA_KINDS.map((k) => (
            <button
              type="button"
              key={k}
              role="radio"
              aria-checked={kind === k}
              className={`kind-chip${kind === k ? ' active' : ''}`}
              style={{ ['--kind' as string]: KIND_STYLE[k].color }}
              onClick={() => setKind(k)}
            >
              <Icon name={KIND_STYLE[k].icon} size={15} />
              {AGENDA_KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <Field label="Titolo" error={errors.title} hint="Ad esempio: Webinar di orientamento, Consegna tesina">
          {(p) => <input {...p} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />}
        </Field>
        <div className="form-row">
          <Field label="Giorno" error={errors.date}>
            {(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
          </Field>
          <Field label="Inizio" error={errors.startTime}>
            {(p) => <input {...p} type="time" value={start} disabled={allDay} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="Fine (facoltativa)" error={errors.endTime}>
            {(p) => <input {...p} type="time" value={end} disabled={allDay} onChange={(e) => setEnd(e.target.value)} />}
          </Field>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          Tutto il giorno
        </label>
        <div className="form-row">
          <Field label="Ripetizione" error={errors.recurrence}>
            {(p) => (
              <select {...p} value={recurrence} onChange={(e) => setRecurrence(e.target.value as Recurrence)}>
                {RECURRENCES.map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABEL[r]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {recurrence !== 'none' && (
            <Field label="Fino al (facoltativo)" error={errors.recurrenceUntil}>
              {(p) => <input {...p} type="date" value={until} min={date} onChange={(e) => setUntil(e.target.value)} />}
            </Field>
          )}
          <Field label="Promemoria" error={errors.reminderMinutes} hint={allDay ? 'Senza orario si considera alle 9:00.' : undefined}>
            {(p) => (
              <select {...p} value={reminder} onChange={(e) => setReminder(e.target.value)}>
                <option value="">Solo il mattino stesso</option>
                {REMINDER_CHOICES.map((m) => (
                  <option key={m} value={m}>
                    {reminderText(m)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {initial && initial.recurrence !== 'none' && (
          <p className="hint small">Stai modificando tutta la serie: le modifiche valgono per ogni ripetizione.</p>
        )}
        <Field label="Luogo o link (facoltativo)" error={errors.location} hint="Un indirizzo https si apre con un clic.">
          {(p) => <input {...p} value={location} onChange={(e) => setLocation(e.target.value)} maxLength={1000} />}
        </Field>
        {subjects.length > 0 && (
          <Field label="Materia (facoltativa)" error={errors.subjectId}>
            {(p) => (
              <select {...p} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">Nessuna</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.courseName} › {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label="Note (facoltative)" error={errors.notes}>
          {(p) => <textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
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
            {busy ? 'Salvataggio…' : 'Salva'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Voce del calendario: un esame o un impegno, con data e ordinamento comuni. */
export type AgendaItem =
  | { type: 'exam'; id: string; date: string; sort: string; title: string; color: string; exam: ExamWithPath }
  | { type: 'event'; id: string; date: string; sort: string; title: string; color: string; event: AgendaEvent }

export function agendaItems(exams: ExamWithPath[], events: AgendaEvent[]): AgendaItem[] {
  const out: AgendaItem[] = []
  for (const e of exams) {
    if (e.date) out.push({ type: 'exam', id: e.id, date: e.date, sort: `${e.date} 00`, title: e.name, color: subjectColor(e.subjectId), exam: e })
  }
  for (const ev of events) {
    // Le ripetizioni hanno lo stesso impegno in più giorni: l'id della voce include il giorno.
    out.push({ type: 'event', id: `${ev.id}@${ev.date}`, date: ev.date, sort: `${ev.date} ${ev.startTime ?? '01'}`, title: ev.title, color: KIND_STYLE[ev.kind].color, event: ev })
  }
  return out.sort((a, b) => a.sort.localeCompare(b.sort))
}

/** Per gli elenchi "in arrivo": di un impegno che si ripete si mostra solo la prossima volta. */
export function nextPerSeries(items: AgendaItem[]): AgendaItem[] {
  const seen = new Set<string>()
  return items.filter((it) => {
    if (it.type !== 'event' || it.event.recurrence === 'none') return true
    if (seen.has(it.event.id)) return false
    seen.add(it.event.id)
    return true
  })
}

function useCalendarData() {
  return useLoad(async () => {
    const from = isoDay(new Date(new Date().getFullYear() - 1, 0, 1))
    return {
      exams: await call('examsAll'),
      events: await call('listAgenda', from),
      subjects: await call('dashboardSubjects'),
      studied: await call('studyDays', from)
    }
  }, [])
}

/** Importa ed esporta l'agenda in formato .ics (Google Calendar, Outlook, calendario del telefono). */
function IcsMenu({ onImported }: { onImported: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (what: 'import' | 'export') => {
    setBusy(true)
    try {
      if (what === 'export') {
        const file = await call('agendaExportIcs', true)
        if (file) toast('Agenda esportata: puoi aprirla con Google Calendar, Outlook o il calendario del telefono')
      } else {
        const r = await call('agendaImportIcs')
        if (r) {
          toast(
            `Importati ${plural(r.imported, 'impegno', 'impegni')}` +
              (r.duplicates ? `, ${r.duplicates} già presenti` : '') +
              (r.skipped ? `, ${r.skipped} non letti (ripetizioni non supportate)` : '')
          )
          onImported()
        }
      }
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button className="btn" disabled={busy} onClick={() => void run('import')} title="Aggiungi impegni da un file .ics (Google Calendar, Outlook…)">
        <Icon name="upload" />
        Importa .ics
      </button>
      <button className="btn" disabled={busy} onClick={() => void run('export')} title="Salva agenda ed esami in un file .ics">
        <Icon name="download" />
        Esporta .ics
      </button>
    </>
  )
}

function useEventActions(reload: () => void) {
  const toast = useToast()
  const [editing, setEditing] = useState<{ event?: AgendaEvent; date?: string } | null>(null)
  const [deleting, setDeleting] = useState<AgendaEvent | null>(null)
  const dialogs = (subjects: SubjectRow[]) => (
    <>
      {editing && (
        <EventDialog
          subjects={subjects}
          initial={editing.event}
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
        title="Eliminare l’impegno?"
        danger
        confirmLabel="Elimina"
        message={
          <p>
            “{deleting?.title}” verrà tolto dall’agenda
            {deleting && deleting.recurrence !== 'none' ? ', con tutte le sue ripetizioni' : ''}.
          </p>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          await call('deleteAgendaEvent', deleting!.id)
          setDeleting(null)
          toast('Impegno eliminato')
          reload()
        }}
      />
    </>
  )
  return { add: (date?: string) => setEditing({ date }), edit: (event: AgendaEvent) => setEditing({ event }), remove: setDeleting, dialogs }
}

export function CalendarPage({ date }: { date?: string }) {
  const data = useCalendarData()
  const actions = useExamActions(data.reload)
  const events = useEventActions(data.reload)
  const [selected, setSelected] = useState(date ?? todayIso())
  const [view, setView] = useState(() => {
    const d = parseDay(date ?? todayIso())
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const move = (delta: number) =>
    setView((v) => {
      const d = new Date(v.y, v.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  const goToday = () => {
    const t = new Date()
    setView({ y: t.getFullYear(), m: t.getMonth() })
    setSelected(todayIso())
  }
  // Frecce: giorno precedente o successivo; Pagina su/giù: mese; N: nuovo impegno.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      if (document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return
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
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault()
        events.add(selected)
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
        subtitle="La tua agenda: esami, webinar, lezioni e altri impegni. Scegli un giorno per vedere, aggiungere o togliere."
        icon="calendar"
        tone="danger"
        actions={
          <>
            <IcsMenu onImported={data.reload} />
            <button className="btn" disabled={!data.data?.subjects.length} onClick={() => actions.add(selected)}>
              <Icon name="exam" />
              Nuovo esame
            </button>
            <button className="btn btn-primary" onClick={() => events.add(selected)}>
              <Icon name="calendarAdd" />
              Nuovo impegno
            </button>
          </>
        }
      />
      <LoadState state={data}>
        {({ exams, events: evs, subjects, studied }) => {
          const items = agendaItems(exams, evs)
          const byDay = new Map<string, AgendaItem[]>()
          for (const it of items) byDay.set(it.date, [...(byDay.get(it.date) ?? []), it])
          const studiedDays = new Map(studied.map((d) => [d.day, d]))
          const dayItems = byDay.get(selected) ?? []
          const dayStudy = studiedDays.get(selected)
          const monthCount = items.filter((it) => parseDay(it.date).getMonth() === view.m && parseDay(it.date).getFullYear() === view.y).length
          const upcoming = nextPerSeries(items.filter((it) => it.date >= today)).slice(0, 6)
          const sel = parseDay(selected)
          return (
            <div className="calendar-layout">
              <section className="panel ios-cal" aria-label="Calendario mensile">
                <div className="ios-cal-head">
                  <h2>
                    <span className="ios-cal-month">{cap(MONTHS[view.m]!)}</span> <span className="ios-cal-year">{view.y}</span>
                  </h2>
                  <span className="muted small">{plural(monthCount, 'voce', 'voci')}</span>
                  <span className="ios-cal-nav">
                    <button className="btn btn-small btn-ghost" onClick={goToday}>
                      Oggi
                    </button>
                    <button className="btn btn-small btn-ghost btn-icon" aria-label="Mese precedente" title="Mese precedente (PagSu)" onClick={() => move(-1)}>
                      <Icon name="prev" />
                    </button>
                    <button className="btn btn-small btn-ghost btn-icon" aria-label="Mese successivo" title="Mese successivo (PagGiù)" onClick={() => move(1)}>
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
                    const st = studiedDays.get(iso)
                    return (
                      <button
                        key={iso}
                        role="gridcell"
                        aria-selected={iso === selected}
                        aria-label={`${d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })}${list.length ? `, ${plural(list.length, 'voce', 'voci')}` : ''}${st ? ', giorno di studio' : ''}`}
                        className={`ios-day${outside ? ' outside' : ''}${iso === today ? ' today' : ''}${iso === selected ? ' selected' : ''}${(d.getDay() + 6) % 7 >= 5 ? ' weekend' : ''}${st ? ' studied' : ''}`}
                        onClick={() => {
                          setSelected(iso)
                          if (outside) setView({ y: d.getFullYear(), m: d.getMonth() })
                        }}
                        onDoubleClick={() => events.add(iso)}
                      >
                        <span className="ios-day-num">{d.getDate()}</span>
                        <span className="ios-day-chips">
                          {list.slice(0, 2).map((it) => (
                            <span key={it.id} className={`ios-chip${it.type === 'exam' ? ' ios-chip-exam' : ''}`} style={{ ['--kind' as string]: it.color }}>
                              {it.type === 'event' && it.event.startTime ? `${it.event.startTime} ` : ''}
                              {it.title}
                            </span>
                          ))}
                          {list.length > 2 && <span className="ios-chip-more">+{list.length - 2}</span>}
                        </span>
                        <span className="ios-day-dots" aria-hidden="true">
                          {list.slice(0, 3).map((it) => (
                            <span key={it.id} className="ios-dot" style={{ background: it.color }} />
                          ))}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="muted small ios-cal-hint">
                  Doppio clic su un giorno (o tasto N) per un nuovo impegno. Frecce per cambiare giorno. Il trattino verde segna i giorni in cui hai
                  studiato.
                </p>
              </section>

              <aside className="calendar-side">
                <section className="panel day-panel" aria-label="Agenda del giorno">
                  <div className="day-panel-head">
                    <div>
                      <p className="eyebrow">{selected === today ? 'Oggi' : cap(sel.toLocaleDateString('it-IT', { weekday: 'long' }))}</p>
                      <h2>{sel.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
                    </div>
                    <span className="day-panel-add">
                      <button className="btn btn-small" onClick={() => events.add(selected)} title="Nuovo impegno in questo giorno">
                        <Icon name="plus" size={15} />
                        Impegno
                      </button>
                      <button className="btn btn-small btn-ghost" disabled={!subjects.length} onClick={() => actions.add(selected)} title="Nuovo esame in questo giorno">
                        <Icon name="exam" size={15} />
                        Esame
                      </button>
                    </span>
                  </div>
                  {dayStudy && (
                    <p className="study-note">
                      <Icon name="flame" size={14} />
                      Hai risposto a {plural(dayStudy.correct + dayStudy.wrong, 'domanda', 'domande')} ({dayStudy.correct} giuste)
                    </p>
                  )}
                  {dayItems.length === 0 ? (
                    <p className="muted small">Niente in programma in questo giorno.</p>
                  ) : (
                    <ul className="day-events">
                      {dayItems.map((it) =>
                        it.type === 'exam' ? (
                          <li key={it.id} className="day-event" style={{ ['--subject' as string]: it.color }}>
                            <div className="min0">
                              <span className="kind-tag" style={{ ['--kind' as string]: it.color }}>
                                <Icon name="exam" size={12} /> Esame
                              </span>
                              <strong className="clamp-2">{it.exam.name}</strong>
                              <span className="muted small truncate">
                                {it.exam.subjectName} · {it.exam.courseName}
                              </span>
                              {it.exam.notes && <span className="muted small clamp-2">{it.exam.notes}</span>}
                            </div>
                            <span className="exam-actions">
                              <button className="btn btn-small btn-ghost btn-icon" aria-label={`Modifica ${it.exam.name}`} title="Modifica" onClick={() => actions.edit(it.exam)}>
                                <Icon name="edit" />
                              </button>
                              <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" aria-label={`Elimina ${it.exam.name}`} title="Elimina" onClick={() => actions.remove(it.exam)}>
                                <Icon name="trash" />
                              </button>
                            </span>
                          </li>
                        ) : (
                          <li key={it.id} className="day-event" style={{ ['--subject' as string]: it.color }}>
                            <div className="min0">
                              <span className="kind-tag" style={{ ['--kind' as string]: it.color }}>
                                <Icon name={KIND_STYLE[it.event.kind].icon} size={12} /> {AGENDA_KIND_LABEL[it.event.kind]} · {timeText(it.event)}
                              </span>
                              {(it.event.recurrence !== 'none' || it.event.reminderMinutes !== null) && (
                                <span className="muted small event-flags">
                                  {it.event.recurrence !== 'none' && (
                                    <span title="Impegno che si ripete">
                                      <Icon name="repeat" size={12} /> {RECURRENCE_LABEL[it.event.recurrence]}
                                    </span>
                                  )}
                                  {it.event.reminderMinutes !== null && (
                                    <span title="Promemoria di Windows">
                                      <Icon name="bell" size={12} /> {reminderText(it.event.reminderMinutes)}
                                    </span>
                                  )}
                                </span>
                              )}
                              <strong className="clamp-2">{it.event.title}</strong>
                              <Place text={it.event.location} />
                              {it.event.notes && <span className="muted small clamp-2">{it.event.notes}</span>}
                            </div>
                            <span className="exam-actions">
                              <button className="btn btn-small btn-ghost btn-icon" aria-label={`Modifica ${it.event.title}`} title="Modifica" onClick={() => events.edit(it.event)}>
                                <Icon name="edit" />
                              </button>
                              <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" aria-label={`Elimina ${it.event.title}`} title="Elimina" onClick={() => events.remove(it.event)}>
                                <Icon name="trash" />
                              </button>
                            </span>
                          </li>
                        )
                      )}
                    </ul>
                  )}
                </section>
                <section className="panel" aria-label="In arrivo">
                  <p className="eyebrow">In arrivo</p>
                  {upcoming.length === 0 ? (
                    <p className="muted small">Niente in programma.</p>
                  ) : (
                    <ul className="upcoming-mini">
                      {upcoming.map((it) => (
                        <li key={it.id}>
                          <button
                            className="upcoming-mini-btn"
                            onClick={() => {
                              setSelected(it.date)
                              const p = parseDay(it.date)
                              setView({ y: p.getFullYear(), m: p.getMonth() })
                            }}
                          >
                            <span className="ios-dot" style={{ background: it.color }} />
                            <span className="min0 truncate">{it.title}</span>
                            <span className="muted small nowrap">{countdownText(daysFromToday(it.date))}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </aside>
              {actions.dialogs(subjects)}
              {events.dialogs(subjects)}
            </div>
          )
        }}
      </LoadState>
    </>
  )
}
