import { useState, type FormEvent } from 'react'
import type { DeleteImpact } from '../../../core/model'
import { errorMessage, fieldErrors } from '../api'
import { Field, Modal, plural } from './ui'
import { Icon } from './icons'

/** Modulo nome + descrizione, usato per corsi, materie e panieri. */
export function NameDescriptionModal({
  open,
  title,
  nameLabel,
  initial,
  onClose,
  onSave
}: {
  open: boolean
  title: string
  nameLabel: string
  initial?: { name: string; description: string }
  onClose: () => void
  onSave: (v: { name: string; description: string }) => Promise<void>
}) {
  return (
    <Modal title={title} open={open} onClose={onClose}>
      {open && <NameDescriptionForm nameLabel={nameLabel} initial={initial} onClose={onClose} onSave={onSave} />}
    </Modal>
  )
}

function NameDescriptionForm({
  nameLabel,
  initial,
  onClose,
  onSave
}: {
  nameLabel: string
  initial?: { name: string; description: string }
  onClose: () => void
  onSave: (v: { name: string; description: string }) => Promise<void>
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setErrors({})
    try {
      await onSave({ name, description })
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label={nameLabel} error={errors.name}>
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
        <button type="button" className="btn" onClick={onClose} disabled={busy}><Icon name="close" />
          Annulla
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="save" />
          {busy ? 'Salvataggio…' : 'Salva'}
        </button>
      </div>
    </form>
  )
}

export function ExamModal({
  open,
  initial,
  onClose,
  onSave
}: {
  open: boolean
  initial?: { name: string; date: string | null; notes: string }
  onClose: () => void
  onSave: (v: { name: string; date: string | null; notes: string }) => Promise<void>
}) {
  return (
    <Modal title={initial ? 'Modifica esame' : 'Nuovo esame'} open={open} onClose={onClose}>
      {open && <ExamForm initial={initial} onClose={onClose} onSave={onSave} />}
    </Modal>
  )
}

function ExamForm({
  initial,
  onClose,
  onSave
}: {
  initial?: { name: string; date: string | null; notes: string }
  onClose: () => void
  onSave: (v: { name: string; date: string | null; notes: string }) => Promise<void>
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [date, setDate] = useState(initial?.date ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    setError(null)
    try {
      await onSave({ name, date: date || null, notes })
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field label="Nome dell'esame o appello" error={errors.name} hint="Ad esempio: Appello di gennaio">
        {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />}
      </Field>
      <Field label="Data (facoltativa)" error={errors.date}>
        {(p) => <input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
      </Field>
      <Field label="Note (facoltative)" error={errors.notes}>
        {(p) => <textarea {...p} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      {error && !Object.keys(errors).length && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}><Icon name="close" />
          Annulla
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}><Icon name="save" />
          {busy ? 'Salvataggio…' : 'Salva'}
        </button>
      </div>
    </form>
  )
}

/** Testo che spiega cosa verrà eliminato insieme all'elemento. */
export function impactText(impact: DeleteImpact | null): string {
  if (!impact) return ''
  const parts: string[] = []
  if (impact.subjects) parts.push(plural(impact.subjects, 'materia', 'materie'))
  if (impact.exams) parts.push(plural(impact.exams, 'esame', 'esami'))
  if (impact.panieri) parts.push(plural(impact.panieri, 'paniere', 'panieri'))
  if (impact.questions) parts.push(plural(impact.questions, 'domanda', 'domande'))
  if (impact.lessons) parts.push(plural(impact.lessons, 'lezione con i file allegati', 'lezioni con i file allegati'))
  return parts.length ? `Verranno eliminati anche: ${parts.join(', ')}.` : 'Non contiene altri elementi.'
}
