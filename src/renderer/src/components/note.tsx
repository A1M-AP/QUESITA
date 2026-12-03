/**
 * Nota personale su una domanda: una spiegazione scritta da te, da rileggere in Lettura,
 * nel dettaglio della domanda e dopo un errore nei quiz.
 */
import { useEffect, useState } from 'react'
import { call, errorMessage } from '../api'
import { Icon } from './icons'
import { useToast } from './ui'

export function PersonalNote({
  questionId,
  initial,
  compact = false,
  onSaved
}: {
  questionId: string
  /** Testo già noto (evita una richiesta); undefined = da caricare. */
  initial?: string
  compact?: boolean
  onSaved?: (text: string) => void
}) {
  const toast = useToast()
  const [text, setText] = useState(initial ?? '')
  const [draft, setDraft] = useState(initial ?? '')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (initial !== undefined) {
      setText(initial)
      setDraft(initial)
      return
    }
    let stale = false
    call('questionNoteGet', questionId).then(
      (t) => {
        if (stale) return
        setText(t)
        setDraft(t)
      },
      () => {}
    )
    return () => {
      stale = true
    }
  }, [questionId, initial])

  const save = async () => {
    setBusy(true)
    try {
      await call('questionNoteSet', questionId, draft)
      setText(draft.trim())
      setEditing(false)
      onSaved?.(draft.trim())
      toast(draft.trim() ? 'Nota salvata' : 'Nota eliminata')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    return (
      <div className="note-box note-edit">
        <label className="note-title" htmlFor={`note-${questionId}`}>
          <Icon name="sticky" size={14} /> La tua nota
        </label>
        <textarea
          id={`note-${questionId}`}
          rows={compact ? 3 : 4}
          maxLength={4000}
          value={draft}
          autoFocus
          placeholder="Scrivi una spiegazione con parole tue, un trucco per ricordare, un riferimento del libro…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              void save()
            }
            if (e.key === 'Escape') {
              e.stopPropagation()
              setDraft(text)
              setEditing(false)
            }
          }}
        />
        <div className="actions">
          <button className="btn btn-small btn-primary" disabled={busy} onClick={() => void save()}>
            <Icon name="save" size={14} />
            Salva <kbd>Ctrl+Invio</kbd>
          </button>
          <button
            className="btn btn-small"
            disabled={busy}
            onClick={() => {
              setDraft(text)
              setEditing(false)
            }}
          >
            Annulla
          </button>
        </div>
      </div>
    )
  }
  if (!text) {
    return (
      <button className="btn btn-small btn-ghost note-add" onClick={() => setEditing(true)} title="Aggiungi una spiegazione personale a questa domanda">
        <Icon name="sticky" size={14} />
        Aggiungi una nota
      </button>
    )
  }
  return (
    <div className="note-box">
      <p className="note-title">
        <Icon name="sticky" size={14} /> La tua nota
        <button className="btn btn-small btn-ghost btn-icon" aria-label="Modifica la nota" title="Modifica la nota" onClick={() => setEditing(true)}>
          <Icon name="edit" size={14} />
        </button>
      </p>
      <p className="prewrap">{text}</p>
    </div>
  )
}
