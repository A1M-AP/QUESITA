/**
 * Impostazioni dell'intelligenza artificiale: modalità, provider, chiavi, consenso, limiti e utilizzo.
 * Le chiavi si inseriscono qui ma non tornano mai all'interfaccia: si vedono solo gli ultimi caratteri.
 */
import { useState, type FormEvent } from 'react'
import { PROVIDER_KIND_LABEL, PROVIDER_KINDS, PROVIDER_PRESETS, type ProviderKind } from '../../../core/settings'
import type { AiOptions, AiStatus, ProviderForm } from '../../../shared/api'
import { call, errorMessage, fieldErrors } from '../api'
import { ConfirmDialog, Field, LoadState, Modal, Section, formatDateTime, plural, useLoad, useToast } from '../components/ui'

type Provider = AiStatus['providers'][number]
type Estimate = AiStatus['pendingEstimate']

/** Importo nella valuta dei prezzi inseriti dall'utente (nessun simbolo: la valuta la sceglie l'utente). */
const money = (n: number) => n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: n < 1 ? 4 : 2 })
const thousands = (n: number) => n.toLocaleString('it-IT')

/** Testo della stima: richieste, token e, se l'utente ha indicato i prezzi, costo indicativo. */
export function estimateText(e: Estimate): string {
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
        Non vengono mai inviati i file importati, le note, i nomi di corsi e panieri o altri dati del computer. Il provider
        tratta i dati secondo le proprie condizioni: leggile prima di acconsentire.
      </p>
    </>
  )
}

function ProviderModal({
  initial,
  onClose,
  onSaved
}: {
  initial: Provider | null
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
      : { name: '', kind: 'anthropic', ...PROVIDER_PRESETS.anthropic, priceInputPerM: null, priceOutputPerM: null }
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<ProviderForm>) => setForm((f) => ({ ...f, ...patch }))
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
          {(p) => <input {...p} value={form.model} onChange={(e) => set({ model: e.target.value })} required />}
        </Field>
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
            Annulla
          </button>
          <button className="btn btn-primary" disabled={busy}>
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
          La chiave viene cifrata con il gestore credenziali di Windows e salvata solo su questo computer, fuori dal database e
          dalle copie di sicurezza. Non sarà più mostrata: vedrai solo gli ultimi caratteri.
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
            Annulla
          </button>
          <button className="btn btn-primary" disabled={busy || key.trim() === ''}>
            {busy ? 'Salvataggio…' : 'Salva la chiave'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function ProviderCard({
  p,
  index,
  count,
  onStatus
}: {
  p: Provider
  index: number
  count: number
  onStatus: (s: AiStatus) => void
}) {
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
            {PROVIDER_KIND_LABEL[p.kind]} · <code>{p.baseUrl}</code> · modello <code>{p.model}</code>
          </p>
          {!p.state.ready && <p className="small">Manca: {p.state.missing.join(', ')}.</p>}
        </div>
        <div className="actions">
          <button className="btn btn-small" disabled={index === 0} aria-label={`Sposta ${p.name} su`} onClick={() => void run(() => call('aiMoveProvider', p.id, 'up'), 'Ordine aggiornato')}>
            ↑
          </button>
          <button
            className="btn btn-small"
            disabled={index === count - 1}
            aria-label={`Sposta ${p.name} giù`}
            onClick={() => void run(() => call('aiMoveProvider', p.id, 'down'), 'Ordine aggiornato')}
          >
            ↓
          </button>
          <button className="btn btn-small" onClick={() => setEditing(true)}>
            Modifica
          </button>
          <button className="btn btn-small btn-danger-ghost" onClick={() => setConfirmDelete('provider')}>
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
              {p.keyHint !== null ? 'Non leggibile su questo computer. ' : 'Non salvata. '}
              <button className="link" onClick={() => setKeyOpen(true)}>
                Inserisci la chiave
              </button>
            </>
          )}
        </dd>
        <dt>Invio dei dati</dt>
        <dd>
          {p.consentAt ? (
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
        <dt>Prezzi indicativi</dt>
        <dd>
          {p.priceInputPerM !== null && p.priceOutputPerM !== null
            ? `${p.priceInputPerM} input · ${p.priceOutputPerM} output per milione di token`
            : 'Non indicati: nessuna stima dei costi'}
        </dd>
      </dl>
      <div className="actions">
        <button
          className="btn btn-small"
          disabled={testing || !p.hasKey}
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
          {testing ? 'Prova in corso…' : 'Prova la connessione'}
        </button>
        <span className="muted small">La prova invia solo un breve messaggio di test, nessuna domanda.</span>
      </div>

      {editing && <ProviderModal initial={p} onClose={() => setEditing(false)} onSaved={(s) => (setEditing(false), onStatus(s), toast('Provider salvato'))} />}
      {keyOpen && <KeyModal provider={p} onClose={() => setKeyOpen(false)} onSaved={(s) => (setKeyOpen(false), onStatus(s), toast('Chiave salvata'))} />}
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

export function AiSettingsSection() {
  const toast = useToast()
  const loaded = useLoad(() => call('aiStatus'), [])
  const [status, setStatus] = useState<AiStatus | null>(null)
  const [adding, setAdding] = useState(false)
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
      actions={
        <button className="btn" onClick={() => setAdding(true)}>
          Aggiungi provider
        </button>
      }
    >
      <LoadState state={loaded}>
        {() =>
          s && (
            <>
              <p className="muted">
                Con l’AI cloud le domande vengono inviate al provider che configuri, con la tua chiave, per una valutazione
                della risposta. Il modello non consulta fonti: l’esito resta “verifica parziale” o “da rivedere”, mai
                “verificata”. Senza AI nessun dato lascia il computer.
              </p>
              <fieldset className="kind-switch">
                <legend>Modalità di verifica</legend>
                <label className={`chip${s.mode === 'off' ? ' chip-active' : ''}`}>
                  <input type="radio" name="ai-mode" checked={s.mode === 'off'} onChange={() => void update({ aiMode: 'off' })} />
                  Solo controlli locali (nessun invio)
                </label>
                <label className={`chip${s.mode === 'cloud' ? ' chip-active' : ''}`}>
                  <input type="radio" name="ai-mode" checked={s.mode === 'cloud'} onChange={() => void update({ aiMode: 'cloud' })} />
                  AI cloud
                </label>
              </fieldset>
              {s.mode === 'cloud' && !s.cloudActive && (
                <p className="banner banner-info">
                  Nessun provider è pronto: aggiungine uno, salva la chiave e dai il consenso all’invio. Fino ad allora si usano i
                  controlli locali.
                </p>
              )}
              {s.mode === 'cloud' && !s.online && <p className="banner banner-info">Il computer risulta offline: l’AI cloud riprenderà quando torna la connessione.</p>}
              {!s.encryption.available && (
                <p className="banner banner-error" role="alert">
                  {s.encryption.reason} Le chiavi non possono essere salvate.
                </p>
              )}

              <div className="field-row">
                <div className="field">
                  <label htmlFor="ai-limit">Richieste cloud al giorno (massimo, prove di connessione incluse)</label>
                  <input
                    id="ai-limit"
                    type="number"
                    min={1}
                    max={10000}
                    defaultValue={s.dailyLimit}
                    onBlur={(e) => Number(e.target.value) !== s.dailyLimit && void update({ aiDailyLimit: Number(e.target.value) })}
                  />
                  <p className="hint">
                    Oggi: {plural(s.today.requests, 'richiesta', 'richieste')}, ne restano {s.today.remaining}.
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
                <input type="checkbox" checked={s.fallbackToLocal} onChange={(e) => void update({ aiFallbackToLocal: e.target.checked })} /> Se
                l’AI cloud non è disponibile usa i controlli locali (altrimenti le domande restano in attesa)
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
                  onClose={() => setAdding(false)}
                  onSaved={(next) => {
                    setAdding(false)
                    setStatus(next)
                    toast('Provider aggiunto: ora salva la chiave e dai il consenso')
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
