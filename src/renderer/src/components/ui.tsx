import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode
} from 'react'
import { dragHasFiles, droppedPaths, errorMessage } from '../api'
import { Icon, IconBadge, type IconName, type Tone } from './icons'
import { useNav } from '../nav'

// ---------------------------------------------------------------------------
// Caricamento dati
// ---------------------------------------------------------------------------

export interface Loaded<T> {
  data: T | null
  error: string | null
  loading: boolean
  reload: () => void
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true
  })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    fn().then(
      (data) => alive && setState({ data, error: null, loading: false }),
      (e) => alive && setState({ data: null, error: errorMessage(e), loading: false })
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])
  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) }
}

/** Mostra caricamento, errore o contenuto. */
export function LoadState<T>({
  state,
  children
}: {
  state: Loaded<T>
  children: (data: T) => ReactNode
}) {
  if (state.error) {
    return (
      <div className="banner banner-error" role="alert">
        <Icon name="alert" />
        <p className="banner-text">{state.error}</p>
        <button className="btn" onClick={state.reload}><Icon name="retry" />
          Riprova
        </button>
      </div>
    )
  }
  if (state.data === null) {
    return (
      <p className="muted loading-line" role="status" aria-live="polite">
        <Icon name="loading" className="spin" /> Caricamento…
      </p>
    )
  }
  return <>{children(state.data)}</>
}

// ---------------------------------------------------------------------------
// Struttura pagina
// ---------------------------------------------------------------------------

export interface Crumb {
  label: string
  onClick?: () => void
}

export function PageHeader({
  title,
  subtitle,
  crumbs,
  actions,
  icon,
  tone = 'accent',
  help
}: {
  title: string
  subtitle?: string
  crumbs?: Crumb[]
  actions?: ReactNode
  icon?: IconName
  tone?: Tone
  /** Sezione della guida da aprire con il pulsante "Aiuto". */
  help?: string
}) {
  const nav = useNav()
  return (
    <header className="page-header">
      {crumbs && crumbs.length > 0 && (
        <nav aria-label="Percorso" className="crumbs">
          {crumbs.map((c, i) => (
            <span key={i}>
              {c.onClick ? (
                <button className="link" onClick={c.onClick}>
                  {c.label}
                </button>
              ) : (
                c.label
              )}
              {i < crumbs.length - 1 && (
                <span aria-hidden="true" className="crumb-sep">
                  ›
                </span>
              )}
            </span>
          ))}
        </nav>
      )}
      <div className="page-header-row">
        <div className="page-title">
          {icon && <IconBadge name={icon} tone={tone} size={22} />}
          <div>
            <h1>{title}</h1>
            {subtitle && <p className="muted">{subtitle}</p>}
          </div>
        </div>
        {(actions || help) && (
          <div className="actions">
            {actions}
            {help && (
              <button className="btn btn-ghost help-link" onClick={() => nav({ page: 'guide', section: help })} title="Apri la guida">
                <Icon name="help" />
                Aiuto
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  )
}

export function EmptyState({
  title,
  text,
  action,
  icon = 'inbox'
}: {
  title: string
  text: string
  action?: ReactNode
  icon?: IconName
}) {
  return (
    <div className="empty">
      <IconBadge name={icon} size={26} />
      <h3>{title}</h3>
      <p className="muted">{text}</p>
      {action}
    </div>
  )
}

export function Section({
  title,
  actions,
  children,
  icon
}: {
  title: string
  actions?: ReactNode
  children: ReactNode
  icon?: IconName
}) {
  return (
    <section className="section">
      <div className="section-header">
        <h2>
          {icon && <Icon name={icon} size={18} />}
          {title}
        </h2>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Moduli
// ---------------------------------------------------------------------------

export function Field({
  label,
  error,
  hint,
  children
}: {
  label: string
  error?: string
  hint?: string
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode
}) {
  const id = useId()
  const descId = `${id}-desc`
  return (
    <div className={`field${error ? ' field-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': !!error, 'aria-describedby': error || hint ? descId : undefined })}
      {(error || hint) && (
        <p id={descId} className={error ? 'error-text' : 'hint'}>
          {error ?? hint}
        </p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Finestre di dialogo (elemento <dialog> nativo: gestisce Esc e il focus)
// ---------------------------------------------------------------------------

export function Modal({
  title,
  open,
  onClose,
  children,
  wide
}: {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' modal-wide' : ''}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      {open && (
        <>
          <h2 id={titleId}>{title}</h2>
          {children}
        </>
      )}
    </dialog>
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => Promise<void> | void
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title={title} open={open} onClose={onCancel}>
      <div className="modal-body">{message}</div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="modal-actions">
        <button className="btn" onClick={onCancel} disabled={busy} autoFocus><Icon name="close" />
          Annulla
        </button>
        <button
          className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              await onConfirm()
            } catch (e) {
              setError(errorMessage(e))
            } finally {
              setBusy(false)
            }
          }}
        >
          <Icon name={busy ? 'loading' : danger ? 'trash' : 'check'} className={busy ? 'spin' : undefined} />
          {busy ? 'Attendere…' : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Notifiche brevi
// ---------------------------------------------------------------------------

interface ToastItem {
  id: number
  text: string
  kind: 'success' | 'error'
}

const ToastContext = createContext<(text: string, kind?: ToastItem['kind']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const push = useCallback((text: string, kind: ToastItem['kind'] = 'success') => {
    const id = Date.now() + Math.random()
    setItems((l) => [...l, { id, text, kind }])
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <Icon name={t.kind === 'error' ? 'alert' : 'ok'} size={18} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)

// ---------------------------------------------------------------------------
// Formattazione
// ---------------------------------------------------------------------------

export function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('it-IT', { dateStyle: 'medium', timeStyle: 'short' })
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

/**
 * Zona su cui trascinare file dal computer. Restituisce le proprietà da applicare all'elemento
 * e se un trascinamento è in corso sopra di esso.
 */
export function useFileDrop(onPaths: (paths: string[]) => void, enabled = true) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const props = {
    onDragEnter: (e: ReactDragEvent) => {
      if (!enabled || !dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      depth.current++
      setOver(true)
    },
    onDragOver: (e: ReactDragEvent) => {
      if (!enabled || !dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1)
      if (depth.current === 0) setOver(false)
    },
    onDrop: (e: ReactDragEvent) => {
      if (!enabled || !dragHasFiles(e.dataTransfer)) return
      e.preventDefault()
      e.stopPropagation()
      depth.current = 0
      setOver(false)
      const paths = droppedPaths(e.dataTransfer)
      if (paths.length) onPaths(paths)
    }
  }
  return { over, props }
}
