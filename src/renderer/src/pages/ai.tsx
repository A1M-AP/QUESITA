/**
 * Impostazioni dell'intelligenza artificiale: modalità, provider, chiavi, consenso, limiti e utilizzo.
 * Le chiavi si inseriscono qui ma non tornano mai all'interfaccia: si vedono solo gli ultimi caratteri.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  AI_MODE_LABEL,
  AI_MODES,
  FREE_AI_PRESETS,
  PROVIDER_KIND_LABEL,
  PROVIDER_KINDS,
  PROVIDER_PRESETS,
  type ProviderKind
} from '../../../core/settings'
import type { AiOptions, AiStatus, ProviderForm } from '../../../shared/api'
import type { BuiltinStatus } from '../../../core/ai/builtinModels'
import { call, errorMessage, fieldErrors } from '../api'
import { ConfirmDialog, Field, LoadState, Modal, Section, formatDateTime, plural, useLoad, useToast } from '../components/ui'
import { Icon } from '../components/icons'

type Provider = AiStatus['providers'][number]
type Estimate = AiStatus['pendingEstimate']

/** Importo nella valuta dei prezzi inseriti dall'utente (nessun simbolo: la valuta la sceglie l'utente). */
const money = (n: number) => n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })
const thousands = (n: number) => n.toLocaleString('it-IT')

/** Testo della stima: richieste, token e, se l'utente ha indicato i prezzi, costo indicativo. */
export function estimateText(e: Estimate, localFirst = false): string {
  if (localFirst) return 'Le domande vengono elaborate dal modello locale su questo computer: nessun invio in rete e nessun costo.'
  const base = `${plural(e.requests, 'richiesta', 'richieste')}${e.providerName ? ` a ${e.providerName}` : ''}, circa ${thousands(e.inputTokens + e.outputTokens)} token`
  return e.cost === null
    ? `${base}. Costo non stimabile: indica i prezzi del provider nelle impostazioni.`
    : `${base}, costo indicativo ${money(e.cost)} (nella valuta dei prezzi che hai indicato).`
}

/** Cosa viene inviato al provider: mostrato prima del consenso. */
export function DataSentList() {
  return (
    <>
      <p>Per ogni domanda da verificare vengono inviati al provider solo:</p>
      <ul>
        <li>il testo della domanda;</li>
        <li>le opzioni, per le domande a scelta multipla;</li>
        <li>la risposta indicata come corretta;</li>
        <li>i codici delle segnalazioni dell’importazione (es. “risposta incerta nel documento”).</li>
      </ul>
      <p>
        Non vengono mai inviati i file importati, le note, i nomi di corsi e panieri o altri dati del computer. Il provider tratta i dati
        secondo le proprie condizioni: leggile prima di acconsentire.
      </p>
    </>
  )
}

function ProviderModal({
  initial,
  prefill,
  models,
  onClose,
  onSaved
}: {
  initial: Provider | null
  prefill?: Partial<ProviderForm>
  models?: string[]
  onClose: () => void
  onSaved: (s: AiStatus) => void
}) {
  const [form, setForm] = useState<ProviderForm>(
    initial
      ? {
          id: initial.id,
          name: initial.name,
          kind: initial.kind,
          baseUrl: initial.baseUrl,
          model: initial.model,
          enabled: initial.enabled,
          priceInputPerM: initial.priceInputPerM,
          priceOutputPerM: initial.priceOutputPerM
        }
      : { name: '', kind: 'anthropic', ...PROVIDER_PRESETS.anthropic, priceInputPerM: null, priceOutputPerM: null, ...prefill }
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [listed, setListed] = useState<string[] | null>(null)
  const [listing, setListing] = useState(false)
  const set = (patch: Partial<ProviderForm>) => setForm((f) => ({ ...f, ...patch }))
  const listModels = async () => {
    if (!initial) return
    setListing(true)
    try {
      const m = await call('aiListModels', initial.id)
      setListed(m)
      if (m.length === 0) setErrors((e) => ({ ...e, model: 'Il servizio non ha restituito modelli.' }))
    } catch (err) {
      setErrors((e) => ({ ...e, model: errorMessage(err) }))
    } finally {
      setListing(false)
    }
  }
  const price = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      onSaved(await call('aiSaveProvider', form))
    } catch (err) {
      setErrors({ form: errorMessage(err), ...fieldErrors(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={initial ? 'Modifica provider' : 'Aggiungi un provider AI'} open onClose={onClose}>
      <form onSubmit={submit} className="modal-body">
        <Field label="Nome" error={errors.name} hint="Un nome a tua scelta, per riconoscerlo.">
          {(p) => <input {...p} value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} required />}
        </Field>
        <Field label="Tipo di API" error={errors.kind}>
          {(p) => (
            <select
              {...p}
              value={form.kind}
              onChange={(e) => {
                const kind = e.target.value as ProviderKind
                set(initial ? { kind } : { kind, ...PROVIDER_PRESETS[kind] })
              }}
            >
              {PROVIDER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PROVIDER_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label="Indirizzo del servizio"
          error={errors.baseUrl}
          hint="https obbligatorio. Cambiando indirizzo andranno ridati consenso e, se cambia il dominio, la chiave."
        >
          {(p) => <input {...p} value={form.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} inputMode="url" required />}
        </Field>
        <Field label="Modello" error={errors.model} hint="Il nome esatto del modello, come indicato dal provider.">
          {(p) =>
            models && models.length > 0 ? (
              <select {...p} value={form.model} onChange={(e) => set({ model: e.target.value })} required>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input
                  {...p}
                  value={form.model}
                  onChange={(e) => set({ model: e.target.value })}
                  list={listed ? 'provider-models' : undefined}
                  required
                />
                {listed && (
                  <datalist id="provider-models">
                    {listed.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                )}
              </>
            )
          }
        </Field>
        {initial && form.kind === 'openai-compatible' && !(models && models.length > 0) && (
          <div className="model-list-row">
            <button type="button" className="btn btn-small" onClick={() => void listModels()} disabled={listing}>
              <Icon name="search" size={16} />
              {listing ? 'Richiesta in corso…' : 'Mostra i modelli del servizio'}
            </button>
            <span className="muted small">
              {listed
                ? `${listed.length} modelli: scrivi nel campo per sceglierne uno. Un nome preciso è spesso più stabile di un alias come “-latest”.`
                : 'Chiede al servizio l’elenco dei modelli: non invia contenuti e non conta nel limite giornaliero.'}
            </span>
          </div>
        )}
        <div className="field-row">
          <Field label="Prezzo input (per 1M token)" error={errors.priceInputPerM} hint="Facoltativo, solo per le stime.">
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                value={form.priceInputPerM ?? ''}
                onChange={(e) => set({ priceInputPerM: price(e.target.value) })}
              />
            )}
          </Field>
          <Field label="Prezzo output (per 1M token)" error={errors.priceOutputPerM}>
            {(p) => (
              <input
                {...p}
                inputMode="decimal"
                value={form.priceOutputPerM ?? ''}
                onChange={(e) => set({ priceOutputPerM: price(e.target.value) })}
              />
            )}
          </Field>
        </div>
        {errors.form && (
          <p className="error-text" role="alert">
            {errors.form}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            <Icon name="close" />
            Annulla
          </button>
          <button className="btn btn-primary" disabled={busy}>
            <Icon name="save" />
            {busy ? 'Salvataggio…' : 'Salva'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function KeyModal({ provider, onClose, onSaved }: { provider: Provider; onClose: () => void; onSaved: (s: AiStatus) => void }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={`Chiave per ${provider.name}`} open onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            const s = await call('aiSetKey', provider.id, key)
            setKey('')
            onSaved(s)
          } catch (err) {
            setError(errorMessage(err))
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted small">
          La chiave viene cifrata con il gestore credenziali di Windows e salvata solo su questo computer, fuori dal database e dalle copie
          di sicurezza. Non sarà più mostrata: vedrai solo gli ultimi caratteri.
        </p>
        <Field label="Chiave API" error={error ?? undefined}>
          {(p) => (
            <input
              {...p}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              required
            />
          )}
        </Field>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            <Icon name="close" />
            Annulla
          </button>
          <button className="btn btn-primary" disabled={busy || key.trim() === ''}>
            <Icon name="key" />
            {busy ? 'Salvataggio…' : 'Salva la chiave'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function ProviderCard({ p, index, count, onStatus }: { p: Provider; index: number; count: number; onStatus: (s: AiStatus) => void }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [keyOpen, setKeyOpen] = useState(false)
  const [consentOpen, setConsentOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<'provider' | 'key' | null>(null)
  const [testing, setTesting] = useState(false)
  const run = async (fn: () => Promise<AiStatus>, message: string) => {
    try {
      onStatus(await fn())
      toast(message)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <li className="provider-card">
      <div className="provider-head">
        <div>
          <strong>{p.name}</strong>{' '}
          <span className={`tag ${p.state.ready ? 'tag-ok' : 'tag-muted'}`}>{p.state.ready ? 'Pronto' : 'Non pronto'}</span>
          <p className="muted small">
            {p.local ? 'Su questo computer' : 'Cloud'} · {PROVIDER_KIND_LABEL[p.kind]} · <code>{p.baseUrl}</code> · modello{' '}
            <code>{p.model}</code>
          </p>
          {!p.state.ready && <p className="small">Manca: {p.state.missing.join(', ')}.</p>}
        </div>
        <div className="actions">
          <button
            className="btn btn-small"
            disabled={index === 0}
            aria-label={`Sposta ${p.name} su`}
            onClick={() => void run(() => call('aiMoveProvider', p.id, 'up'), 'Ordine aggiornato')}
          >
            <Icon name="up" />
          </button>
          <button
            className="btn btn-small"
            disabled={index === count - 1}
            aria-label={`Sposta ${p.name} giù`}
            onClick={() => void run(() => call('aiMoveProvider', p.id, 'down'), 'Ordine aggiornato')}
          >
            <Icon name="down" />
          </button>
          <button className="btn btn-small" onClick={() => setEditing(true)}>
            <Icon name="edit" />
            Modifica
          </button>
          <button className="btn btn-small btn-danger-ghost" onClick={() => setConfirmDelete('provider')}>
            <Icon name="trash" />
            Elimina
          </button>
        </div>
      </div>

      <dl className="kv provider-kv">
        <dt>Chiave</dt>
        <dd>
          {p.hasKey ? (
            <>
              Salvata e cifrata {p.keyHint ? <code>••••{p.keyHint}</code> : null}{' '}
              <button className="link" onClick={() => setKeyOpen(true)}>
                Sostituisci
              </button>{' '}
              ·{' '}
              <button className="link" onClick={() => setConfirmDelete('key')}>
                Elimina la chiave
              </button>
            </>
          ) : (
            <>
              {p.keyHint !== null
                ? 'Non leggibile su questo computer. '
                : p.local
                  ? 'Non necessaria per i servizi locali. '
                  : 'Non salvata. '}
              <button className="link" onClick={() => setKeyOpen(true)}>
                Inserisci la chiave
              </button>
            </>
          )}
        </dd>
        <dt>Invio dei dati</dt>
        <dd>
          {p.local ? (
            'Non necessario: i dati restano su questo computer.'
          ) : p.consentAt ? (
            <>
              Consenso dato il {formatDateTime(p.consentAt)}{' '}
              <button className="link" onClick={() => void run(() => call('aiSetConsent', p.id, false), 'Consenso revocato')}>
                Revoca
              </button>
            </>
          ) : (
            <button className="link" onClick={() => setConsentOpen(true)}>
              Leggi cosa viene inviato e acconsenti
            </button>
          )}
        </dd>
        <dt>Attivo</dt>
        <dd>
          <label className="check">
            <input
              type="checkbox"
              checked={p.enabled}
              onChange={(e) =>
                void run(
                  () =>
                    call('aiSaveProvider', {
                      id: p.id,
                      name: p.name,
                      kind: p.kind,
                      baseUrl: p.baseUrl,
                      model: p.model,
                      enabled: e.target.checked,
                      priceInputPerM: p.priceInputPerM,
                      priceOutputPerM: p.priceOutputPerM
                    }),
                  e.target.checked ? 'Provider attivato' : 'Provider disattivato'
                )
              }
            />{' '}
            Usa questo provider per le verifiche
          </label>
        </dd>
        {!p.local && <dt>Prezzi indicativi</dt>}
        <dd hidden={p.local}>
          {p.priceInputPerM !== null && p.priceOutputPerM !== null
            ? `${p.priceInputPerM} input · ${p.priceOutputPerM} output per milione di token`
            : 'Non indicati: nessuna stima dei costi'}
        </dd>
      </dl>
      <div className="actions">
        <button
          className="btn btn-small"
          disabled={testing || (!p.hasKey && !p.local)}
          onClick={async () => {
            setTesting(true)
            try {
              const r = await call('aiTestProvider', p.id)
              toast(r.ok ? `Connessione riuscita${r.model ? ` (modello ${r.model})` : ''}` : r.message, r.ok ? 'success' : 'error')
              // La prova conta nel limite giornaliero: aggiorna i contatori.
              onStatus(await call('aiStatus'))
            } catch (e) {
              toast(errorMessage(e), 'error')
            } finally {
              setTesting(false)
            }
          }}
        >
          <Icon name="plug" />
          {testing ? 'Prova in corso…' : 'Prova la connessione'}
        </button>
        <span className="muted small">
          La prova invia solo un breve messaggio di test, nessuna domanda.
          {p.local && ' Il primo avvio di un modello locale può richiedere qualche minuto.'}
        </span>
      </div>

      {editing && (
        <ProviderModal
          initial={p}
          onClose={() => setEditing(false)}
          onSaved={(s) => (setEditing(false), onStatus(s), toast('Provider salvato'))}
        />
      )}
      {keyOpen && (
        <KeyModal
          provider={p}
          onClose={() => setKeyOpen(false)}
          onSaved={(s) => (setKeyOpen(false), onStatus(s), toast('Chiave salvata'))}
        />
      )}
      <ConfirmDialog
        open={consentOpen}
        title={`Inviare dati a ${p.name}?`}
        confirmLabel="Acconsento"
        message={
          <>
            <DataSentList />
            <p>
              Destinazione: <code>{p.baseUrl}</code>. Puoi revocare il consenso in ogni momento.
            </p>
          </>
        }
        onCancel={() => setConsentOpen(false)}
        onConfirm={async () => {
          onStatus(await call('aiSetConsent', p.id, true))
          setConsentOpen(false)
          toast('Consenso registrato')
        }}
      />
      <ConfirmDialog
        open={confirmDelete !== null}
        title={confirmDelete === 'key' ? 'Eliminare la chiave?' : `Eliminare ${p.name}?`}
        confirmLabel="Elimina"
        danger
        message={
          <p>
            {confirmDelete === 'key'
              ? 'La chiave viene cancellata da questo computer. Il provider resta configurato ma non potrà essere usato finché non inserisci una nuova chiave.'
              : 'Vengono eliminati il provider e la sua chiave. Le verifiche già fatte restano nello storico.'}
          </p>
        }
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          const what = confirmDelete
          setConfirmDelete(null)
          onStatus(await call(what === 'key' ? 'aiDeleteKey' : 'aiDeleteProvider', p.id))
          toast(what === 'key' ? 'Chiave eliminata' : 'Provider eliminato')
        }}
      />
    </li>
  )
}

const gb = (n: number) =>
  n >= 1024 ** 3 * 0.95
    ? `${(n / 1024 ** 3).toLocaleString('it-IT', { maximumFractionDigits: 1 })} GB`
    : `${Math.max(1, Math.round(n / 1024 ** 2)).toLocaleString('it-IT')} MB`

/** Modulo per aggiungere un modello al catalogo senza aprire il file. */
function CatalogAddDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (st: BuiltinStatus) => void }) {
  const toast = useToast()
  const [form, setForm] = useState({ name: '', url: '', file: '', note: '' })
  const [busy, setBusy] = useState(false)
  // Il nome del file si ricava dall'indirizzo, se finisce con .gguf.
  const fileFromUrl = (url: string) => {
    try {
      const last = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
      return /\.gguf$/i.test(last) ? last.replace(/[^\w.\-]+/g, '_') : ''
    } catch {
      return ''
    }
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const st = await call('builtinAiCatalogAdd', {
        name: form.name.trim(),
        url: form.url.trim(),
        file: form.file.trim(),
        ...(form.note.trim() ? { note: form.note.trim() } : {})
      })
      onAdded(st)
      toast('Modello aggiunto al catalogo')
      setForm({ name: '', url: '', file: '', note: '' })
      onClose()
    } catch (err) {
      toast(errorMessage(err), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="Aggiungi un modello al catalogo" open={open} onClose={onClose}>
      <form onSubmit={submit} className="catalog-form">
        <p className="muted small">
          Incolla l’indirizzo di un file .gguf (per esempio da Hugging Face, pulsante «Copy download link»). Il modello comparirà tra quelli
          da scaricare; il download parte solo quando premi «Scarica».
        </p>
        <Field label="Indirizzo del file (https)">
          {(p) => (
            <input
              {...p}
              type="url"
              required
              placeholder="https://huggingface.co/…/resolve/main/modello-Q4_K_M.gguf"
              value={form.url}
              onChange={(e) => {
                const url = e.target.value
                setForm((f) => ({ ...f, url, file: f.file && f.file !== fileFromUrl(f.url) ? f.file : fileFromUrl(url) }))
              }}
            />
          )}
        </Field>
        <Field label="Nome da mostrare">
          {(p) => (
            <input
              {...p}
              required
              maxLength={80}
              placeholder="Es. Mistral 7B"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Nome del file" hint="Deve finire con .gguf. Si compila da solo dall’indirizzo.">
          {(p) => <input {...p} required maxLength={180} value={form.file} onChange={(e) => setForm({ ...form, file: e.target.value })} />}
        </Field>
        <Field label="Nota (facoltativa)">
          {(p) => <input {...p} maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />}
        </Field>
        <div className="actions catalog-form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Annulla
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            <Icon name="plus" size={16} />
            Aggiungi
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** AI integrata: un modello eseguito dentro QUESITA, senza programmi esterni. */
function BuiltinAiPanel() {
  const toast = useToast()
  const [st, setSt] = useState<BuiltinStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const load = useCallback(() => call('builtinAiStatus').then(setSt, () => {}), [])
  useEffect(() => {
    void load()
  }, [load])
  const downloading = !!st?.download && !st.download.done && !st.download.error
  useEffect(() => {
    if (!downloading && st?.engine !== 'loading' && !st?.copying) return
    const id = setInterval(() => void load(), 1000)
    return () => clearInterval(id)
  }, [downloading, st?.engine, st?.copying, load])
  const run = async (fn: () => Promise<BuiltinStatus | null>, ok?: string) => {
    setBusy(true)
    try {
      const next = await fn()
      if (next) setSt(next)
      if (ok && next) toast(ok)
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  if (!st) return null
  const d = st.download
  return (
    <div className="panel builtin-ai" id="settings-builtin-ai">
      <div className="builtin-head">
        <div>
          <strong>AI integrata</strong>
          <p className="muted small">
            Un modello AI che gira dentro QUESITA, senza installare altro e senza Internet: le domande non lasciano il PC. Usa la scheda
            video se c’è. Viene usata come AI locale (dopo il cloud, se configurato) per le verifiche.
          </p>
        </div>
        <span className={`tag ${st.engine === 'ready' ? 'tag-ok' : st.engine === 'error' ? 'tag-error' : 'tag-muted'}`}>
          {st.selected
            ? st.engine === 'ready'
              ? `Pronta${st.gpu ? ` · scheda video (${st.gpu})` : ' · processore'}`
              : st.engine === 'loading'
                ? 'Caricamento del modello…'
                : st.engine === 'error'
                  ? 'Errore'
                  : 'Attiva (si carica al primo uso)'
            : 'Nessun modello'}
        </span>
      </div>
      {st.engineError && <p className="banner banner-error small">{st.engineError}</p>}

      {st.models.length > 0 && (
        <ul className="builtin-models">
          {st.models.map((m) => (
            <li key={m.file}>
              <label className="check">
                <input
                  type="radio"
                  name="builtin-model"
                  checked={st.selected === m.file}
                  onChange={() => void run(() => call('builtinAiSelect', m.file), 'Modello scelto')}
                />{' '}
                <span>
                  <strong>{m.file.replace(/\.gguf$/i, '')}</strong> <span className="muted small">· {gb(m.bytes)}</span>
                </span>
              </label>
              <button
                className="btn btn-small btn-ghost"
                disabled={busy}
                onClick={() => void run(() => call('builtinAiRemove', m.file), 'Modello eliminato')}
                title="Elimina il file del modello"
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
          {st.selected && (
            <li>
              <label className="check">
                <input
                  type="radio"
                  name="builtin-model"
                  checked={false}
                  onChange={() => void run(() => call('builtinAiSelect', null), 'AI integrata spenta')}
                />{' '}
                <span>Spenta</span>
              </label>
            </li>
          )}
        </ul>
      )}

      {d && !d.done && (
        <div className="builtin-download">
          <p className="small">{d.error ? d.error : `Download di ${d.file}: ${gb(d.received)}${d.total ? ` di ${gb(d.total)}` : ''}`}</p>
          {!d.error && (
            <>
              <div className="progress-line" aria-hidden="true">
                <span style={{ width: `${Math.min(100, (d.received / Math.max(1, d.total)) * 100)}%` }} />
              </div>
              <button className="btn btn-small" onClick={() => void run(() => call('builtinAiCancelDownload'))}>
                <Icon name="close" size={16} />
                Annulla
              </button>
            </>
          )}
        </div>
      )}

      <div className="builtin-add">
        {st.recommended
          .filter((r) => !st.models.some((m) => m.file === r.file))
          .map((r) => (
            <div key={r.id} className="builtin-rec">
              <div>
                <strong>{r.name}</strong>{' '}
                <span className="muted small">
                  {r.bytes ? `· ${gb(r.bytes)} ` : ''}· licenza {r.license}
                  {r.custom ? ' · dal tuo catalogo' : ''}
                </span>
                <p className="muted small">{r.note}</p>
              </div>
              <button
                className="btn btn-small"
                disabled={busy || downloading}
                onClick={() => void run(() => call('builtinAiDownload', r.id), 'Download avviato')}
              >
                <Icon name="download" size={16} />
                {(() => {
                  const part = st.partials.find((x) => x.file === r.file)
                  return part ? `Riprendi (${gb(part.bytes)}${r.bytes ? ` di ${gb(r.bytes)}` : ''})` : 'Scarica'
                })()}
              </button>
            </div>
          ))}
        <div className="builtin-actions">
          <button className="btn btn-small" disabled={busy} onClick={() => void run(() => call('builtinAiChooseFile'), 'Modello aggiunto')}>
            <Icon name="fileUp" size={16} />
            Aggiungi un file .gguf
          </button>
          {st.selected && (
            <button
              className="btn btn-small"
              disabled={busy || st.engine === 'loading'}
              onClick={async () => {
                setTest('Prova in corso: il primo caricamento del modello può richiedere fino a un minuto…')
                try {
                  const r = await call('builtinAiTest')
                  setTest(r.ok ? `Funziona (${r.model}).` : r.message)
                } catch (e) {
                  setTest(errorMessage(e))
                }
                void load()
              }}
            >
              <Icon name="play" size={16} />
              Prova il modello
            </button>
          )}
        </div>
        {test && <p className="muted small">{test}</p>}
      </div>

      {(st.previous || st.copying || st.copyError) && (
        <div className={`banner ${st.copyError ? 'banner-error' : 'banner-info'} small models-previous`} role="status">
          {st.copying ? (
            <span>Copia dei modelli nella nuova cartella in corso… (un modello di qualche GB richiede circa un minuto)</span>
          ) : st.copyError ? (
            <span>{st.copyError}</span>
          ) : st.previous ? (
            <>
              <span>
                Nella cartella usata prima (<code>{st.previous.dir}</code>) ci sono{' '}
                {st.previous.files.length === 1 ? 'un modello' : `${st.previous.files.length} modelli`} (
                {st.previous.files.map((m) => `${m.file.replace(/\.gguf$/i, '')}, ${gb(m.bytes)}`).join('; ')}). Copiali qui per usarli
                senza riscaricarli: l’originale resta dov’è.
              </span>
              <button className="btn btn-small btn-primary" disabled={busy} onClick={() => void run(() => call('builtinAiCopyPrevious'))}>
                <Icon name="download" size={16} />
                Copia qui
              </button>
            </>
          ) : null}
        </div>
      )}

      <div className="models-folder" id="settings-models-folder">
        <div className="models-folder-icon" aria-hidden="true">
          <Icon name="folder" size={22} />
        </div>
        <div className="models-folder-body">
          <strong>Cartella dei modelli</strong>
          <code className="path-chip" title={st.dir}>
            {st.dir}
          </code>
          <p className="muted small">
            Qui ci sono i file dei modelli (formato .gguf). Per aggiungerne uno a mano copialo in questa cartella e premi «Aggiorna
            l’elenco»: comparirà tra i modelli da scegliere. I modelli consigliati si scaricano da Hugging Face (file ufficiali).
          </p>
          <div className="builtin-actions">
            <button
              className="btn btn-small btn-primary"
              onClick={() => call('builtinAiOpenFolder').catch((e) => toast(errorMessage(e), 'error'))}
            >
              <Icon name="folder" size={16} />
              Apri la cartella
            </button>
            <button
              className="btn btn-small"
              onClick={async () => {
                await navigator.clipboard.writeText(st.dir).catch(() => undefined)
                toast('Percorso copiato')
              }}
            >
              <Icon name="paperclip" size={16} />
              Copia il percorso
            </button>
            <button className="btn btn-small" disabled={busy} onClick={() => void run(() => call('builtinAiStatus'), 'Elenco aggiornato')}>
              <Icon name="repeat" size={16} />
              Aggiorna l’elenco
            </button>
          </div>
          <div className="models-catalog">
            <div>
              <strong className="small">Catalogo dei modelli da scaricare</strong>
              <p className="muted small">
                Il file <code>{st.catalog.path.split(/[\\/]/).pop()}</code> nella stessa cartella elenca i modelli proposti per il download.
                Aggiungine uno con il modulo, oppure apri il file nel Blocco note e modificalo a mano: le istruzioni sono nel file.
              </p>
            </div>
            <div className="actions">
              <button className="btn btn-small btn-primary" onClick={() => setAdding(true)}>
                <Icon name="plus" size={16} />
                Aggiungi un modello
              </button>
              <button className="btn btn-small" onClick={() => call('builtinAiOpenCatalog').catch((e) => toast(errorMessage(e), 'error'))}>
                <Icon name="edit" size={16} />
                Apri il file
              </button>
            </div>
          </div>
          <CatalogAddDialog open={adding} onClose={() => setAdding(false)} onAdded={setSt} />
          {st.catalog.problems.length > 0 && (
            <div className="banner banner-warn banner-stack small catalog-problems">
              Alcune voci del catalogo non sono valide e sono state ignorate:
              <ul>
                {st.catalog.problems.slice(0, 5).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function AiSettingsSection() {
  const toast = useToast()
  const loaded = useLoad(() => call('aiStatus'), [])
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [adding, setAdding] = useState<{ prefill?: Partial<ProviderForm>; models?: string[] } | null>(null)
  const [found, setFound] = useState<Awaited<ReturnType<typeof call<'aiDiscoverLocal'>>> | null>(null)
  const [searching, setSearching] = useState(false)
  const s = status ?? loaded.data

  const update = async (patch: Partial<AiOptions>) => {
    try {
      const next = await call('aiUpdateOptions', patch)
      setStatus(next)
      toast('Impostazione salvata')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <Section
      title="Intelligenza artificiale"
      icon="ai"
      actions={
        <>
          <button
            className="btn"
            disabled={searching}
            onClick={async () => {
              setSearching(true)
              try {
                setFound(await call('aiDiscoverLocal'))
              } catch (e) {
                toast(errorMessage(e), 'error')
              } finally {
                setSearching(false)
              }
            }}
          >
            <Icon name="search" />
            {searching ? 'Ricerca…' : 'Cerca AI locale'}
          </button>
          <button className="btn" onClick={() => setAdding({})}>
            <Icon name="plus" />
            Aggiungi provider
          </button>
        </>
      }
    >
      <LoadState state={loaded}>
        {() =>
          s && (
            <>
              <p className="muted">
                L’AI valuta la risposta indicata per ogni domanda. Con l’<strong>AI locale</strong> (l’AI integrata qui sotto, oppure Ollama
                o LM Studio installati su questo computer) i dati non lasciano il PC; con l’<strong>AI cloud</strong> le domande vengono
                inviate al provider che configuri, con la tua chiave. Il modello non consulta fonti: l’esito resta “verifica parziale” o “da
                rivedere”, mai “verificata”.
              </p>
              <BuiltinAiPanel />
              <fieldset className="kind-switch">
                <legend>Modalità di verifica</legend>
                {AI_MODES.map((m) => (
                  <label key={m} className={`chip${s.mode === m ? ' chip-active' : ''}`}>
                    <input type="radio" name="ai-mode" checked={s.mode === m} onChange={() => void update({ aiMode: m })} />
                    {m === 'off' ? 'Solo controlli locali (nessuna AI)' : AI_MODE_LABEL[m]}
                  </label>
                ))}
              </fieldset>
              <label className="check">
                <input type="checkbox" checked={s.offlineMode} onChange={(e) => void update({ offlineMode: e.target.checked })} />{' '}
                <span>
                  <strong>Modalità offline</strong>: nessuna richiesta verso Internet, anche se l’AI cloud è configurata. L’AI locale e
                  tutte le altre funzioni restano disponibili.
                </span>
              </label>
              {(s.mode === 'local' || s.mode === 'combined') && s.localUnavailableReason && (
                <p className="banner banner-info">AI locale non disponibile ora: {s.localUnavailableReason}.</p>
              )}
              {(s.mode === 'cloud' || s.mode === 'combined') && s.cloudUnavailableReason && (
                <p className="banner banner-info">AI cloud non disponibile ora: {s.cloudUnavailableReason}.</p>
              )}
              {found && (
                <div className="panel discover-panel">
                  <h3 className="subsection-title">Servizi AI locali su questo computer</h3>
                  <ul className="plain-list">
                    {found.map((f) => (
                      <li key={f.baseUrl}>
                        <strong>{f.name}</strong> (<code>{f.baseUrl}</code>):{' '}
                        {!f.reachable
                          ? 'non trovato o non avviato.'
                          : f.models.length === 0
                            ? 'attivo, ma nessun modello installato.'
                            : `${plural(f.models.length, 'modello installato', 'modelli installati')}.`}{' '}
                        {f.reachable && f.models.length > 0 && !s.providers.some((p) => p.baseUrl === f.baseUrl) && (
                          <button
                            className="link"
                            onClick={() =>
                              setAdding({
                                prefill: { name: f.name, kind: 'openai-compatible', baseUrl: f.baseUrl, model: f.models[0] },
                                models: f.models
                              })
                            }
                          >
                            Aggiungi
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="muted small">
                    Per usare un modello locale installa Ollama o LM Studio, scarica un modello e avvia il servizio. Puoi anche aggiungere a
                    mano un altro servizio compatibile su questo computer.
                  </p>
                </div>
              )}
              {(s.mode === 'cloud' || s.mode === 'combined') && !s.offlineMode && !s.online && (
                <p className="banner banner-info">Il computer risulta offline: l’AI cloud riprenderà quando torna la connessione.</p>
              )}
              {!s.encryption.available && (
                <p className="banner banner-error" role="alert">
                  {s.encryption.reason} Le chiavi non possono essere salvate.
                </p>
              )}

              <div className="field-row">
                <div className="field">
                  <label htmlFor="ai-limit">Richieste cloud al giorno (massimo, prove incluse; l’AI locale non ha limite)</label>
                  <input
                    id="ai-limit"
                    type="number"
                    min={1}
                    max={10000}
                    defaultValue={s.dailyLimit}
                    onBlur={(e) => Number(e.target.value) !== s.dailyLimit && void update({ aiDailyLimit: Number(e.target.value) })}
                  />
                  <p className="hint">
                    Oggi: {plural(s.today.requests, 'richiesta cloud', 'richieste cloud')}, ne restano {s.today.remaining}.
                    {s.today.cost !== null && ` Costo indicativo di oggi: ${money(s.today.cost)}.`}
                  </p>
                </div>
                <div className="field">
                  <label htmlFor="ai-bulk">Chiedi conferma oltre (domande in coda)</label>
                  <input
                    id="ai-bulk"
                    type="number"
                    min={1}
                    max={10000}
                    defaultValue={s.bulkThreshold}
                    onBlur={(e) => Number(e.target.value) !== s.bulkThreshold && void update({ aiBulkThreshold: Number(e.target.value) })}
                  />
                  <p className="hint">Oltre questa soglia la coda va in pausa e mostra una stima prima di inviare.</p>
                </div>
              </div>
              <label className="check">
                <input type="checkbox" checked={s.fallbackToLocal} onChange={(e) => void update({ aiFallbackToLocal: e.target.checked })} />{' '}
                Se l’AI (locale o cloud) non è disponibile usa i controlli locali (altrimenti le domande restano in attesa)
              </label>

              <h3 className="subsection-title">Provider</h3>
              {s.providers.length === 0 ? (
                <p className="muted">Nessun provider configurato.</p>
              ) : (
                <>
                  <p className="muted small">Si usa il primo provider pronto; se non risponde si passa al successivo.</p>
                  <ul className="provider-list">
                    {s.providers.map((p, i) => (
                      <ProviderCard key={p.id} p={p} index={i} count={s.providers.length} onStatus={setStatus} />
                    ))}
                  </ul>
                </>
              )}

              <h3 className="subsection-title">
                <Icon name="globe" /> Servizi AI cloud con piano gratuito
              </h3>
              <p className="muted small">
                Modelli pronti da aggiungere: crei una chiave gratuita sul sito del servizio, la incolli qui e dai il consenso. Limiti,
                modelli e condizioni li decide il fornitore e possono cambiare: se la prova non riesce, controlla il nome del modello.
              </p>
              <ul className="free-presets">
                {FREE_AI_PRESETS.map((f) => {
                  const added = s.providers.some((p) => p.baseUrl === f.baseUrl)
                  return (
                    <li key={f.baseUrl} className="panel">
                      <strong>{f.name}</strong>
                      <p className="muted small">{f.note}</p>
                      <div className="actions">
                        <button
                          className="btn btn-small"
                          disabled={added}
                          onClick={() =>
                            setAdding({ prefill: { name: f.name, kind: 'openai-compatible', baseUrl: f.baseUrl, model: f.model } })
                          }
                        >
                          <Icon name={added ? 'check' : 'plus'} size={15} />
                          {added ? 'Già aggiunto' : 'Aggiungi'}
                        </button>
                        <a className="link small" href={f.keyPage} target="_blank" rel="noreferrer">
                          Crea la chiave <Icon name="next" size={13} />
                        </a>
                      </div>
                    </li>
                  )
                })}
              </ul>

              <h3 className="subsection-title">Utilizzo degli ultimi 30 giorni</h3>
              {s.usage.length === 0 ? (
                <p className="muted">Nessuna richiesta inviata.</p>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Giorno</th>
                      <th scope="col">Provider</th>
                      <th scope="col">Richieste</th>
                      <th scope="col">Errori</th>
                      <th scope="col">Token (input / output)</th>
                      <th scope="col">Costo indicativo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.usage.map((r) => (
                      <tr key={`${r.day}-${r.providerId}`}>
                        <td>{new Date(`${r.day}T12:00:00`).toLocaleDateString('it-IT')}</td>
                        <td>{r.providerName}</td>
                        <td>{r.requests}</td>
                        <td>{r.errors}</td>
                        <td>
                          {thousands(r.inputTokens)} / {thousands(r.outputTokens)}
                        </td>
                        <td>{r.cost === null ? '—' : money(r.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {adding && (
                <ProviderModal
                  initial={null}
                  prefill={adding.prefill}
                  models={adding.models}
                  onClose={() => setAdding(null)}
                  onSaved={(next) => {
                    const wasLocal = adding.prefill?.baseUrl?.startsWith('http://')
                    setAdding(null)
                    setStatus(next)
                    toast(
                      wasLocal ? 'Servizio locale aggiunto' : 'Provider aggiunto: se è un servizio cloud, salva la chiave e dai il consenso'
                    )
                  }}
                />
              )}
            </>
          )
        }
      </LoadState>
    </Section>
  )
}
