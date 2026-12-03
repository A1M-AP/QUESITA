/**
 * Esportazione delle domande di un paniere (o di tutti): PDF da stampare o file per Excel.
 */
import { useState } from 'react'
import { call, errorMessage } from '../api'
import { Icon } from './icons'
import { Modal, useToast } from './ui'

export function ExportMenu({ paniereId, label = 'Esporta' }: { paniereId?: string | null; label?: string }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf')
  const [answers, setAnswers] = useState<'inline' | 'end' | 'none'>('inline')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const file = await call('exportQuestions', {
        paniereId: paniereId ?? null,
        format,
        withAnswers: answers !== 'none',
        answersAtEnd: answers === 'end'
      })
      if (file) {
        toast(format === 'pdf' ? 'PDF salvato' : 'File per Excel salvato')
        setOpen(false)
      }
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} title="Esporta le domande in PDF o per Excel">
        <Icon name="download" />
        {label}
      </button>
      {open && (
        <Modal title="Esporta le domande" open onClose={() => setOpen(false)}>
          <fieldset className="kind-switch">
            <legend>Formato</legend>
            <label className={`chip${format === 'pdf' ? ' chip-active' : ''}`}>
              <input type="radio" name="exp-format" checked={format === 'pdf'} onChange={() => setFormat('pdf')} />
              PDF da stampare
            </label>
            <label className={`chip${format === 'csv' ? ' chip-active' : ''}`}>
              <input type="radio" name="exp-format" checked={format === 'csv'} onChange={() => setFormat('csv')} />
              Excel (CSV)
            </label>
          </fieldset>
          <fieldset className="kind-switch">
            <legend>Risposte</legend>
            <label className={`chip${answers === 'inline' ? ' chip-active' : ''}`}>
              <input type="radio" name="exp-ans" checked={answers === 'inline'} onChange={() => setAnswers('inline')} />
              {format === 'pdf' ? 'Evidenziate' : 'Incluse'}
            </label>
            {format === 'pdf' && (
              <label className={`chip${answers === 'end' ? ' chip-active' : ''}`}>
                <input type="radio" name="exp-ans" checked={answers === 'end'} onChange={() => setAnswers('end')} />
                In fondo, per esercitarsi
              </label>
            )}
            <label className={`chip${answers === 'none' ? ' chip-active' : ''}`}>
              <input type="radio" name="exp-ans" checked={answers === 'none'} onChange={() => setAnswers('none')} />
              Senza risposte
            </label>
          </fieldset>
          <p className="muted small">
            {format === 'pdf'
              ? 'Un foglio A4 con le domande numerate e le tue note. Le domande aperte hanno spazio per scrivere.'
              : 'Un file CSV che si apre con Excel: una riga per domanda, una colonna per opzione.'}
          </p>
          <div className="modal-actions">
            <button className="btn" onClick={() => setOpen(false)} disabled={busy}>
              Annulla
            </button>
            <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
              <Icon name="download" />
              {busy ? 'Preparazione…' : 'Esporta…'}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
