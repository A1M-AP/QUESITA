/**
 * Ricerca fonti con servizi gratuiti: impostazioni (Impostazioni › Ricerca fonti) e pannello nella revisione manuale.
 * I risultati sono quelli restituiti dai servizi; l'utente sceglie se aggiungerli come fonte.
 */
import { useState } from 'react'
import { SEARCH_PROVIDERS, type SearchResult } from '../../../core/search/service'
import type { SearchStatus } from '../../../shared/api'
import { call, errorMessage } from '../api'
import { Icon } from '../components/icons'
import { LoadState, Section, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'

export function SearchSettingsSection() {
  const toast = useToast()
  const loaded = useLoad(() => call('searchStatus'), [])
  const [status, setStatus] = useState<SearchStatus | null>(null)
  const [key, setKey] = useState('')
  const s = status ?? loaded.data

  const run = async (p: Promise<SearchStatus>, ok = 'Impostazione salvata') => {
    try {
      setStatus(await p)
      toast(ok)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <Section title="Ricerca fonti (servizi gratuiti)" icon="globe">
      <LoadState state={loaded}>
        {() =>
          s && (
            <>
              <p className="muted">
                Nella revisione manuale di una domanda puoi cercare fonti sul web e aggiungerle con un clic. Viene inviato al servizio
                solo il testo della domanda, e solo quando premi “Cerca fonti”. I risultati (titolo, indirizzo, anteprima) sono quelli
                del servizio: QUESITA non li inventa e non li considera una verifica.
              </p>
              {s.offline && <p className="banner banner-info">Modalità offline attiva: la ricerca sul web è disattivata.</p>}
              <ul className="provider-list">
                {SEARCH_PROVIDERS.map((id) => {
                  const info = s.providers[id]
                  const on = s.settings[id]
                  return (
                    <li key={id} className="panel provider-card">
                      <label className="check">
                        <input type="checkbox" checked={on} onChange={(e) => void run(call('searchUpdate', { [id]: e.target.checked }))} />{' '}
                        <strong>{info.name}</strong>
                        {info.needsKey ? '' : ' · senza chiave'}
                      </label>
                      <p className="muted small">{info.note}</p>
                      {on && (
                        <p className="muted small">
                          Attivandolo acconsenti all’invio del testo delle domande che cerchi a <code>{info.host}</code>.
                        </p>
                      )}
                      {id === 'wikipedia' && on && (
                        <div className="field inline-field">
                          <label htmlFor="wiki-lang">Lingua</label>
                          <select id="wiki-lang" value={s.settings.wikipediaLang} onChange={(e) => void run(call('searchUpdate', { wikipediaLang: e.target.value }))}>
                            {[
                              ['it', 'Italiano'],
                              ['en', 'Inglese'],
                              ['fr', 'Francese'],
                              ['de', 'Tedesco'],
                              ['es', 'Spagnolo']
                            ].map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      {id === 'brave' && (
                        <div className="key-row">
                          {s.braveKeyHint ? (
                            <>
                              <span className="tag tag-ok">
                                <Icon name="key" size={13} /> Chiave salvata ···{s.braveKeyHint}
                              </span>
                              <button className="btn btn-small btn-ghost" onClick={() => void run(call('searchDeleteBraveKey'), 'Chiave eliminata')}>
                                <Icon name="trash" size={15} />
                                Elimina chiave
                              </button>
                            </>
                          ) : (
                            <form
                              className="inline-form"
                              onSubmit={(e) => {
                                e.preventDefault()
                                void run(call('searchSetBraveKey', key), 'Chiave salvata (cifrata)').then(() => setKey(''))
                              }}
                            >
                              <input
                                type="password"
                                autoComplete="off"
                                placeholder="Chiave API di Brave Search"
                                aria-label="Chiave API di Brave Search"
                                value={key}
                                onChange={(e) => setKey(e.target.value)}
                                disabled={!s.encryption.available}
                              />
                              <button className="btn btn-small" disabled={!key.trim() || !s.encryption.available}>
                                <Icon name="save" size={15} />
                                Salva
                              </button>
                              <a className="link small" href="https://api-dashboard.search.brave.com/" target="_blank" rel="noreferrer">
                                Crea la chiave <Icon name="next" size={13} />
                              </a>
                            </form>
                          )}
                          {on && !s.braveKeyHint && <p className="muted small">Senza chiave il servizio resta inattivo.</p>}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
              <div className="field">
                <label htmlFor="search-limit">Ricerche al giorno (massimo)</label>
                <input
                  id="search-limit"
                  type="number"
                  min={1}
                  max={1000}
                  defaultValue={s.settings.dailyLimit}
                  onBlur={(e) => {
                    const n = Math.round(Number(e.target.value))
                    if (n !== s.settings.dailyLimit) void run(call('searchUpdate', { dailyLimit: n }))
                  }}
                />
                <p className="hint">Oggi: {plural(s.today, 'ricerca', 'ricerche')}. Protegge i crediti gratuiti dei servizi con chiave.</p>
              </div>
            </>
          )
        }
      </LoadState>
    </Section>
  )
}

const PROVIDER_LABEL = { wikipedia: 'Wikipedia', brave: 'Brave Search' } as const

/** Pannello "Cerca fonti" nella revisione manuale: aggiunge un risultato come fonte web. */
export function SourceSearchPanel({ questionId, onAdd }: { questionId: string; onAdd: (r: SearchResult) => void }) {
  const nav = useNav()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ results: SearchResult[]; errors: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<Set<string>>(new Set())

  const search = async () => {
    setBusy(true)
    setError(null)
    try {
      setResult(await call('searchForQuestion', questionId))
    } catch (e) {
      setError(errorMessage(e))
      setResult(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="source-search">
      <div className="actions">
        <button type="button" className="btn btn-small" disabled={busy} onClick={() => void search()}>
          <Icon name={busy ? 'loading' : 'globe'} size={15} className={busy ? 'spin' : undefined} />
          {busy ? 'Ricerca…' : 'Cerca fonti sul web'}
        </button>
        <span className="muted small">Invia solo il testo della domanda ai servizi di ricerca che hai attivato.</span>
      </div>
      {error && (
        <p className="muted small" role="alert">
          {error}{' '}
          {error.includes('Impostazioni') && (
            <button type="button" className="link small" onClick={() => nav({ page: 'settings' })}>
              Apri le impostazioni
            </button>
          )}
        </p>
      )}
      {result && (
        <>
          {result.errors.length > 0 && (
            <div className="banner banner-warn small" role="status">
              <Icon name="warn" size={15} />
              <span className="min0">
                {result.errors.length === 1 ? 'Un servizio di ricerca non ha risposto' : `${result.errors.length} servizi di ricerca non hanno risposto`}:{' '}
                {result.errors.join('; ')}
              </span>
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => void search()}>
                <Icon name="retry" size={14} />
                Riprova
              </button>
            </div>
          )}
          {result.results.length === 0 ? (
            <p className="muted small">Nessun risultato.</p>
          ) : (
            <ul className="search-results">
              {result.results.map((r) => (
                <li key={r.url}>
                  <div>
                    <a href={r.url} target="_blank" rel="noreferrer">
                      {r.title}
                    </a>
                    <span className="tag tag-neutral">{PROVIDER_LABEL[r.provider]}</span>
                    {r.snippet && <Snippet text={r.snippet} />}
                    <p className="search-url small">{r.url}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={added.has(r.url)}
                    onClick={() => {
                      onAdd(r)
                      setAdded((s) => new Set(s).add(r.url))
                    }}
                  >
                    <Icon name={added.has(r.url) ? 'check' : 'plus'} size={15} />
                    {added.has(r.url) ? 'Aggiunta' : 'Usa come fonte'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">Apri la pagina e controlla che confermi la risposta prima di salvarla come fonte.</p>
        </>
      )}
    </div>
  )
}

/** Anteprima di un risultato: le prime righe, con "Mostra di più" se il testo è lungo. */
function Snippet({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const short = text.length <= 260 ? text : `${text.slice(0, 260).replace(/\s+\S*$/, '')}…`
  return (
    <p className="muted small">
      {open ? text : short}{' '}
      {text.length > 260 && (
        <button className="link-btn" onClick={() => setOpen(!open)}>
          {open ? 'Mostra meno' : 'Mostra di più'}
        </button>
      )}
    </p>
  )
}
