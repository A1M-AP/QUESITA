/**
 * Lezioni di una materia: titolo, appunti e file allegati di qualsiasi tipo (PDF, slide, audio, video…).
 */
import { useState, type FormEvent } from 'react'
import type { Lesson, LessonFile } from '../../../core/lessons/service'
import { call, errorMessage, fieldErrors, startFileDrag } from '../api'
import { Icon, IconBadge, type IconName } from '../components/icons'
import { ConfirmDialog, EmptyState, Field, LoadState, Modal, Section, formatDateTime, plural, useFileDrop, useLoad, useToast } from '../components/ui'

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

const EXT_ICON: Array<[RegExp, IconName]> = [
  [/^(pdf|docx?|odt|rtf|txt|md|pages)$/, 'file'],
  [/^(xlsx?|ods|csv|numbers)$/, 'csv'],
  [/^(pptx?|odp|key)$/, 'layers'],
  [/^(png|jpe?g|gif|webp|bmp|svg|heic|tiff?)$/, 'image'],
  [/^(mp3|wav|m4a|ogg|flac|aac|wma)$/, 'audio'],
  [/^(mp4|mkv|mov|avi|webm|wmv|m4v)$/, 'video'],
  [/^(zip|rar|7z|tar|gz)$/, 'archive']
]
export const fileIcon = (name: string): IconName => {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return EXT_ICON.find(([rx]) => rx.test(ext))?.[1] ?? 'paperclip'
}

function LessonModal({
  open,
  initial,
  onClose,
  onSave
}: {
  open: boolean
  initial?: { title: string; notes: string }
  onClose: () => void
  onSave: (v: { title: string; notes: string }) => Promise<void>
}) {
  return (
    <Modal title={initial ? 'Modifica lezione' : 'Nuova lezione'} open={open} onClose={onClose}>
      {open && <LessonForm initial={initial} onClose={onClose} onSave={onSave} />}
    </Modal>
  )
}

function LessonForm({
  initial,
  onClose,
  onSave
}: {
  initial?: { title: string; notes: string }
  onClose: () => void
  onSave: (v: { title: string; notes: string }) => Promise<void>
}) {
  const [title, setTitle] = useState(initial?.title ?? '')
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
      await onSave({ title, notes })
    } catch (err) {
      setErrors(fieldErrors(err))
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <Field label="Titolo" error={errors.title} hint="Ad esempio “Lezione 3 – Reti neurali”">
        {(p) => <input {...p} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={200} />}
      </Field>
      <Field label="Appunti (facoltativi)" error={errors.notes}>
        {(p) => <textarea {...p} rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} />}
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
  )
}

function FileRow({ f, onChanged }: { f: LessonFile; onChanged: (l: Lesson) => void }) {
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  return (
    <li
      className="file-row"
      draggable
      title="Trascina il file fuori da QUESITA per copiarlo in una cartella o in un’altra app"
      onDragStart={(e) => {
        e.preventDefault()
        startFileDrag(f.id)
      }}
    >
      <span className="file-icon">
        <Icon name={fileIcon(f.name)} size={18} />
      </span>
      <button
        className="link file-name"
        title="Apri con il programma predefinito"
        onClick={async () => {
          try {
            const r = await call('lessonOpenFile', f.id)
            if (r === 'shown') toast('Per sicurezza i programmi non si aprono da QUESITA: il file è mostrato nella sua cartella.')
          } catch (e) {
            toast(errorMessage(e), 'error')
          }
        }}
      >
        {f.name}
      </button>
      <span className="muted small nowrap">{formatSize(f.sizeBytes)}</span>
      <span className="row-actions">
        <button className="btn btn-small btn-ghost btn-icon" title="Mostra nella cartella" aria-label={`Mostra ${f.name} nella cartella`} onClick={() => call('lessonShowFile', f.id).catch((e) => toast(errorMessage(e), 'error'))}>
          <Icon name="folder" />
        </button>
        <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" title="Rimuovi" aria-label={`Rimuovi ${f.name}`} onClick={() => setConfirm(true)}>
          <Icon name="trash" />
        </button>
      </span>
      <ConfirmDialog
        open={confirm}
        title="Rimuovere il file?"
        danger
        confirmLabel="Rimuovi"
        message={<p>“{f.name}” verrà eliminato dalla cartella dati di QUESITA. Il file originale da cui l’hai aggiunto non viene toccato.</p>}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          onChanged(await call('lessonDeleteFile', f.id))
          setConfirm(false)
          toast('File rimosso')
        }}
      />
    </li>
  )
}

function LessonCard({ lesson, index, count, reload }: { lesson: Lesson; index: number; count: number; reload: () => void }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const total = lesson.files.reduce((n, f) => n + f.sizeBytes, 0)
  const drop = useFileDrop(async (paths) => {
    setBusy(true)
    try {
      await call('lessonAddPaths', lesson.id, paths)
      toast(paths.length === 1 ? 'File aggiunto' : `${paths.length} file aggiunti`)
      setOpen(true)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
      reload()
    }
  })
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <li className={`lesson card${drop.over ? ' drop-over' : ''}`} {...drop.props}>
      {drop.over && (
        <div className="drop-hint" aria-hidden="true">
          <Icon name="paperclip" /> Rilascia per aggiungere a “{lesson.title}”
        </div>
      )}
      <div className="lesson-head">
        <button className="lesson-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <Icon name={open ? 'down' : 'next'} />
          <IconBadge name="lesson" tone="teal" />
          <span>
            <span className="card-title">{lesson.title}</span>
            <span className="cell-sub">
              {plural(lesson.files.length, 'file', 'file')}
              {lesson.files.length > 0 && ` · ${formatSize(total)}`} · aggiornata {formatDateTime(lesson.updatedAt)}
            </span>
          </span>
        </button>
        <span className="actions">
          <button
            className="btn btn-small"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                const l = await call('lessonAddFiles', lesson.id)
                if (l) {
                  toast('File aggiunti')
                  setOpen(true)
                }
              } catch (e) {
                toast(errorMessage(e), 'error')
              } finally {
                setBusy(false)
                reload()
              }
            }}
          >
            <Icon name={busy ? 'loading' : 'paperclip'} className={busy ? 'spin' : undefined} />
            {busy ? 'Copia…' : 'Aggiungi file'}
          </button>
          <button className="btn btn-small btn-ghost btn-icon" disabled={index === 0} aria-label={`Sposta ${lesson.title} su`} onClick={() => run(() => call('lessonMove', lesson.id, 'up'))}>
            <Icon name="up" />
          </button>
          <button className="btn btn-small btn-ghost btn-icon" disabled={index === count - 1} aria-label={`Sposta ${lesson.title} giù`} onClick={() => run(() => call('lessonMove', lesson.id, 'down'))}>
            <Icon name="down" />
          </button>
          <button className="btn btn-small btn-ghost btn-icon" aria-label={`Modifica ${lesson.title}`} title="Modifica" onClick={() => setEditing(true)}>
            <Icon name="edit" />
          </button>
          <button className="btn btn-small btn-ghost btn-icon btn-danger-ghost" aria-label={`Elimina ${lesson.title}`} title="Elimina" onClick={() => setConfirm(true)}>
            <Icon name="trash" />
          </button>
        </span>
      </div>
      {open && (
        <div className="lesson-body">
          {lesson.notes && <p className="prewrap lesson-notes">{lesson.notes}</p>}
          {lesson.files.length === 0 ? (
            <p className="muted small">
              Nessun file. Trascinali qui o usa “Aggiungi file”: PDF, slide, documenti, immagini, audio, video o qualsiasi altro file.
            </p>
          ) : (
            <ul className="file-list">
              {lesson.files.map((f) => (
                <FileRow key={f.id} f={f} onChanged={() => reload()} />
              ))}
            </ul>
          )}
          {lesson.files.length > 0 && (
            <p className="muted small">Puoi trascinare altri file sulla lezione, o trascinare un file fuori per copiarlo dove vuoi.</p>
          )}
        </div>
      )}
      <LessonModal
        open={editing}
        initial={{ title: lesson.title, notes: lesson.notes }}
        onClose={() => setEditing(false)}
        onSave={async (v) => {
          await call('lessonUpdate', lesson.id, v)
          setEditing(false)
          toast('Lezione salvata')
          reload()
        }}
      />
      <ConfirmDialog
        open={confirm}
        title="Eliminare la lezione?"
        danger
        confirmLabel="Elimina"
        message={
          <p>
            “{lesson.title}” e {plural(lesson.files.length, 'il file allegato', 'i file allegati')} verranno eliminati dalla cartella dati di
            QUESITA. I file originali non vengono toccati.
          </p>
        }
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await call('lessonDelete', lesson.id)
          setConfirm(false)
          toast('Lezione eliminata')
          reload()
        }}
      />
    </li>
  )
}

export function LessonsSection({ subjectId }: { subjectId: string }) {
  const toast = useToast()
  const list = useLoad(() => call('lessonList', subjectId), [subjectId])
  const [creating, setCreating] = useState(false)
  return (
    <Section
      title="Lezioni"
      icon="lesson"
      actions={
        <button className="btn" onClick={() => setCreating(true)}>
          <Icon name="plus" />
          Nuova lezione
        </button>
      }
    >
      <LoadState state={list}>
        {(items) =>
          items.length === 0 ? (
            <EmptyState
              icon="lesson"
              title="Nessuna lezione"
              text="Crea una lezione e allega i materiali: PDF, slide, registrazioni, appunti o qualsiasi altro file. I file vengono copiati nella cartella dati di QUESITA."
            />
          ) : (
            <ul className="lesson-list">
              {items.map((l, i) => (
                <LessonCard key={l.id} lesson={l} index={i} count={items.length} reload={list.reload} />
              ))}
            </ul>
          )
        }
      </LoadState>
      <LessonModal
        open={creating}
        onClose={() => setCreating(false)}
        onSave={async (v) => {
          await call('lessonCreate', { subjectId, ...v })
          setCreating(false)
          toast('Lezione creata')
          list.reload()
        }}
      />
    </Section>
  )
}
