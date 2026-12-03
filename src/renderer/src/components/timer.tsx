/**
 * Timer di studio (tecnica del pomodoro): blocchi di concentrazione e pause.
 * Ogni blocco concluso (o fermato dopo almeno un minuto) viene registrato con la materia scelta
 * e compare nelle statistiche. Lo stato resta salvato se si cambia pagina o si riapre l'app.
 */
import { useEffect, useRef, useState } from 'react'
import type { DashboardSubject } from '../../../shared/api'
import { call, errorMessage } from '../api'
import { Icon } from './icons'
import { Field, plural, useToast } from './ui'

interface TimerState {
  phase: 'focus' | 'break'
  plannedMs: number
  /** Tempo già trascorso prima dell'ultima ripresa. */
  doneMs: number
  /** Inizio del tratto in corso; null = in pausa. */
  runningSince: number | null
  /** Inizio del blocco, per la registrazione. */
  startedAt: string
  subjectId: string
  label: string
}

const KEY = 'quesita.studyTimer'
const load = (): TimerState | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as TimerState | null
    return v && typeof v.plannedMs === 'number' ? v : null
  } catch {
    return null
  }
}
const store = (v: TimerState | null) => {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v))
    else localStorage.removeItem(KEY)
  } catch {
    // Solo comodità: se non si può salvare, il timer vale fino alla chiusura.
  }
}
const elapsed = (t: TimerState, now: number) => t.doneMs + (t.runningSince ? now - t.runningSince : 0)
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function notify(title: string, body: string) {
  try {
    if ('Notification' in window) new Notification(title, { body, silent: false })
  } catch {
    // Le notifiche sono un di più: il timer continua anche senza.
  }
}

export function StudyTimer() {
  const toast = useToast()
  const [t, setT] = useState<TimerState | null>(load)
  const [now, setNow] = useState(Date.now())
  const [open, setOpen] = useState(false)
  const [subjects, setSubjects] = useState<DashboardSubject[]>([])
  const [focusMin, setFocusMin] = useState(25)
  const [breakMin, setBreakMin] = useState(5)
  const [subjectId, setSubjectId] = useState('')
  const [label, setLabel] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const saving = useRef(false)

  const update = (v: TimerState | null) => {
    store(v)
    setT(v)
  }

  useEffect(() => {
    call('getSettings')
      .then((s) => {
        setFocusMin(s.timerFocusMinutes)
        setBreakMin(s.timerBreakMinutes)
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    if (open) call('dashboardSubjects').then(setSubjects, () => {})
  }, [open])
  useEffect(() => {
    if (!t?.runningSince) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [t?.runningSince])
  // Chiude il riquadro con un clic fuori o con Esc.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const save = async (state: TimerState, ms: number) => {
    const minutes = Math.round(ms / 60_000)
    if (minutes < 1) return false
    await call('timerSave', { subjectId: state.subjectId || null, label: state.label, startedAt: state.startedAt, minutes })
    return true
  }

  // Fine del blocco: si registra lo studio e parte la pausa (o, finita la pausa, si torna pronti).
  const left = t ? t.plannedMs - elapsed(t, now) : 0
  useEffect(() => {
    if (!t || !t.runningSince || left > 0 || saving.current) return
    saving.current = true
    const done = t
    void (async () => {
      try {
        if (done.phase === 'focus') {
          await save(done, done.plannedMs)
          notify('Blocco di studio concluso', `Hai studiato ${plural(Math.round(done.plannedMs / 60_000), 'minuto', 'minuti')}. Ora una pausa di ${plural(breakMin, 'minuto', 'minuti')}.`)
          toast(`Blocco concluso e registrato. Pausa di ${plural(breakMin, 'minuto', 'minuti')}`)
          update({ ...done, phase: 'break', plannedMs: breakMin * 60_000, doneMs: 0, runningSince: Date.now(), startedAt: new Date().toISOString() })
        } else {
          notify('Pausa finita', 'Quando vuoi, avvia un nuovo blocco di studio.')
          toast('Pausa finita')
          update(null)
        }
      } catch (e) {
        toast(errorMessage(e), 'error')
        update(null)
      } finally {
        saving.current = false
      }
    })()
  }, [left, t])

  const start = () => {
    const minutes = Math.max(1, Math.min(180, Math.round(focusMin)))
    update({
      phase: 'focus',
      plannedMs: minutes * 60_000,
      doneMs: 0,
      runningSince: Date.now(),
      startedAt: new Date().toISOString(),
      subjectId,
      label: label.trim()
    })
    setNow(Date.now())
    void call('updateSettings', { timerFocusMinutes: minutes, timerBreakMinutes: Math.max(1, Math.min(60, Math.round(breakMin))) }).catch(() => {})
    setOpen(false)
  }
  const pause = () => t && update({ ...t, doneMs: elapsed(t, Date.now()), runningSince: null })
  const resume = () => t && update({ ...t, runningSince: Date.now() })
  const stop = async () => {
    if (!t) return
    try {
      if (t.phase === 'focus' && (await save(t, elapsed(t, Date.now())))) toast('Tempo di studio registrato')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
    update(null)
  }

  const running = !!t?.runningSince
  const subjectName = t?.subjectId ? subjects.find((s) => s.id === t.subjectId)?.name : undefined
  return (
    <div className="timer" ref={box}>
      <button
        className={`btn btn-ghost topbar-btn timer-btn${t ? ` timer-on timer-${t.phase}` : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={t ? (t.phase === 'focus' ? 'Blocco di studio in corso' : 'Pausa in corso') : 'Timer di studio'}
      >
        <Icon name={t?.phase === 'break' ? 'coffee' : 'timer'} size={18} />
        {t ? <span className="timer-time">{mmss(left)}</span> : 'Timer'}
        {t && !running && <span className="sr-only">(in pausa)</span>}
      </button>
      {open && (
        <div className="timer-pop panel" role="dialog" aria-label="Timer di studio">
          {t ? (
            <>
              <p className="eyebrow">{t.phase === 'focus' ? 'Concentrazione' : 'Pausa'}</p>
              <p className="timer-big" aria-live="off">
                {mmss(left)}
              </p>
              <div className="progress-line" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (elapsed(t, now) / t.plannedMs) * 100)}%` }} />
              </div>
              {(subjectName || t.label) && <p className="muted small">{[subjectName, t.label].filter(Boolean).join(' · ')}</p>}
              <div className="timer-actions">
                {running ? (
                  <button className="btn" onClick={pause}>
                    <Icon name="pause" />
                    Pausa
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={resume}>
                    <Icon name="play" />
                    Riprendi
                  </button>
                )}
                <button className="btn" onClick={() => void stop()}>
                  <Icon name="stop" />
                  {t.phase === 'focus' ? 'Ferma e registra' : 'Salta la pausa'}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="eyebrow">Timer di studio</p>
              <p className="muted small">Studia a blocchi con brevi pause. Il tempo viene registrato nelle statistiche, anche per materia.</p>
              <div className="form-row">
                <Field label="Studio (min)">
                  {(p) => (
                    <input {...p} type="number" min={1} max={180} value={focusMin} onChange={(e) => setFocusMin(Number(e.target.value) || 1)} />
                  )}
                </Field>
                <Field label="Pausa (min)">
                  {(p) => (
                    <input {...p} type="number" min={1} max={60} value={breakMin} onChange={(e) => setBreakMin(Number(e.target.value) || 1)} />
                  )}
                </Field>
              </div>
              <Field label="Materia (facoltativa)">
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
              <Field label="Cosa studi (facoltativo)">
                  {(p) => (
                    <input {...p} value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Es. capitolo 3" />
                  )}
                </Field>
              <button className="btn btn-primary timer-start" onClick={start}>
                <Icon name="play" />
                Avvia {plural(Math.round(focusMin), 'minuto', 'minuti')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
