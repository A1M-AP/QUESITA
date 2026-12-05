import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AppSettings } from '../../../core/settings'
import { call, errorMessage } from '../api'
import { AiSettingsSection } from './ai'
import { SearchSettingsSection } from './search'
import { ConfirmDialog, LoadState, PageHeader, Section, formatDateTime, plural, useLoad, useToast } from '../components/ui'
import { BrandMark, Icon, type IconName } from '../components/icons'

const MODE_LABEL = {
  'profilo-utente': 'Cartella del profilo utente (predefinita)',
  'portable-accanto-exe': 'Cartella QUESITA-data accanto all’exe (modalità chiavetta)',
  'variabile-ambiente': 'Indicata dalla variabile QUESITA_DATA_DIR'
} as const

const BACKUP_KIND_LABEL = {
  automatica: 'Automatica',
  manuale: 'Manuale',
  migrazione: 'Prima di un aggiornamento',
  sicurezza: 'Prima di ripristino o cancellazione',
  importata: 'Importata da file'
} as const

type Confirm = { title: string; message: ReactNode; confirmLabel: string; danger?: boolean; run: () => Promise<void> }

const CLEAR_ITEMS = [
  {
    what: 'verifications',
    label: 'Cronologia delle verifiche',
    text: 'Elimina gli esiti delle verifiche (anche le conferme manuali). Le domande restano e tornano “da verificare”.'
  },
  { what: 'quiz', label: 'Sessioni e progressi dei quiz', text: 'Elimina tutte le sessioni di quiz e i progressi calcolati da esse.' },
  {
    what: 'aiUsage',
    label: 'Statistiche d’uso dell’AI',
    text: 'Azzera il conteggio di richieste e token (anche quello del limite di oggi).'
  },
  { what: 'archive', label: 'File importati archiviati', text: 'Elimina le copie dei PDF e CSV conservate al momento dell’importazione.' }
] as const

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Voci di sintesi installate in Windows: senza una voce italiana la lettura ad alta voce ha l'accento inglese. */
function VoiceCheck() {
  const toast = useToast()
  const [voices, setVoices] = useState<SpeechSynthesisVoice[] | null>(null)
  useEffect(() => {
    if (!('speechSynthesis' in window)) {
      setVoices([])
      return
    }
    const read = () => setVoices(window.speechSynthesis.getVoices())
    read()
    window.speechSynthesis.addEventListener('voiceschanged', read)
    // Alcune voci arrivano con un attimo di ritardo.
    const t = setTimeout(read, 800)
    return () => {
      clearTimeout(t)
      window.speechSynthesis.removeEventListener('voiceschanged', read)
    }
  }, [])
  if (voices === null) return <p className="muted">Controllo delle voci…</p>
  const italian = voices.filter((v) => v.lang.toLowerCase().startsWith('it'))
  return (
    <div className="settings-block">
      {italian.length > 0 ? (
        <p className="banner banner-info" role="status">
          <Icon name="ok" /> Voce italiana installata: {italian.map((v) => v.name).join(', ')}. La lettura ad alta voce in Lettura userà
          questa voce.
        </p>
      ) : (
        <div className="banner banner-warn banner-stack" role="status">
          <p>
            <strong>Nessuna voce italiana su questo computer.</strong> Le domande vengono lette con una voce{' '}
            {voices.length ? `${voices[0]!.lang.startsWith('en') ? 'inglese' : 'straniera'}` : 'non disponibile'}, quindi con l’accento
            sbagliato.
          </p>
          <ol className="small">
            <li>Apri le impostazioni Voce di Windows con il pulsante qui sotto.</li>
            <li>
              In <em>Gestisci voci</em> scegli <em>Aggiungi voci</em> e installa <em>Italiano (Italia)</em>.
            </li>
            <li>Chiudi e riapri QUESITA: la voce italiana verrà usata da sola.</li>
          </ol>
        </div>
      )}
      <div className="actions">
        <button className="btn" onClick={() => call('openSpeechSettings').catch((e) => toast(errorMessage(e), 'error'))}>
          <Icon name="volume" />
          Apri le impostazioni Voce di Windows
        </button>
        {italian.length > 0 && (
          <button
            className="btn btn-ghost"
            onClick={() => {
              const u = new SpeechSynthesisUtterance('Questa è la voce che userà QUESITA.')
              u.voice = italian[0]!
              u.lang = italian[0]!.lang
              window.speechSynthesis.cancel()
              window.speechSynthesis.speak(u)
            }}
          >
            <Icon name="play" />
            Prova la voce
          </button>
        )}
      </div>
    </div>
  )
}

/** Copia giornaliera anche in una cartella scelta (OneDrive, chiavetta, disco esterno). */
function MirrorBackup({
  settings,
  onChanged,
  onRestore
}: {
  settings: AppSettings
  onChanged: () => void
  onRestore: (name: string) => void
}) {
  const toast = useToast()
  const list = useLoad(() => (settings.backupMirrorDir ? call('backupMirrorList') : Promise.resolve([])), [settings.backupMirrorDir])
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await fn()
      if (done) toast(done)
      onChanged()
      list.reload()
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mirror panel">
      <h3>
        <Icon name="cloud" /> Copia anche in un’altra cartella
      </h3>
      <p className="muted small">
        Scegli una cartella di OneDrive (o una chiavetta, un disco esterno): QUESITA ci salva una copia una volta al giorno, così i dati
        restano al sicuro anche se il computer si guasta. Tiene le ultime {settings.keepBackups} copie.
      </p>
      {settings.backupMirrorDir ? (
        <>
          <p>
            Cartella: <code>{settings.backupMirrorDir}</code>
          </p>
          <div className="actions">
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void run(() => call('backupMirrorNow'), 'Copia salvata nella cartella')}
            >
              <Icon name="backup" />
              Copia ora
            </button>
            <button className="btn" disabled={busy} onClick={() => void run(() => call('backupMirrorChoose'))}>
              <Icon name="folder" />
              Cambia cartella…
            </button>
            <button
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => void run(() => call('backupMirrorClear'), 'Copia nella cartella disattivata')}
            >
              <Icon name="close" />
              Disattiva
            </button>
          </div>
          <LoadState state={list}>
            {(items) =>
              items.length === 0 ? (
                <p className="muted small">Nessuna copia nella cartella.</p>
              ) : (
                <ul className="mirror-list">
                  {items.slice(0, 8).map((b) => (
                    <li key={b.file}>
                      <code className="truncate">{b.name}</code>
                      <span className="muted small nowrap">
                        {formatDateTime(b.createdAt)} · {formatSize(b.sizeBytes)}
                      </span>
                      <button
                        className="btn btn-small"
                        disabled={busy}
                        onClick={async () => {
                          try {
                            const c = await call('backupMirrorImport', b.name)
                            onRestore(c.name)
                          } catch (e) {
                            toast(errorMessage(e), 'error')
                          }
                        }}
                      >
                        <Icon name="history" />
                        Ripristina
                      </button>
                    </li>
                  ))}
                </ul>
              )
            }
          </LoadState>
        </>
      ) : (
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={() => void run(() => call('backupMirrorChoose'), 'Cartella scelta: prima copia salvata')}
        >
          <Icon name="folder" />
          Scegli la cartella…
        </button>
      )}
    </div>
  )
}

type CategoryId = 'generale' | 'ai' | 'ricerca' | 'dati' | 'info'

const CATEGORIES: Array<{ id: CategoryId; label: string; hint: string; icon: IconName }> = [
  { id: 'generale', label: 'Generale', hint: 'Tema, promemoria, importazione, voce', icon: 'settings' },
  { id: 'ai', label: 'Intelligenza artificiale', hint: 'AI integrata, modelli, provider cloud', icon: 'ai' },
  { id: 'ricerca', label: 'Ricerca fonti', hint: 'Wikipedia, Brave e altri servizi', icon: 'globe' },
  { id: 'dati', label: 'Dati e backup', hint: 'Cartella dati, copie, cancellazione', icon: 'disk' },
  { id: 'info', label: 'Informazioni', hint: 'Versione, componenti, novità', icon: 'info' }
]

/** Singole impostazioni cercabili: portano alla categoria e al punto giusto della pagina. */
const SETTINGS_INDEX: Array<{ label: string; cat: CategoryId; anchor: string; keywords: string }> = [
  { label: 'Tema chiaro, scuro, alto contrasto', cat: 'generale', anchor: 'settings-theme', keywords: 'aspetto colori dark light' },
  { label: 'Promemoria degli esami', cat: 'generale', anchor: 'settings-reminders', keywords: 'notifiche avvisi giorni prima' },
  {
    label: 'Regola della risposta sempre nella stessa posizione',
    cat: 'generale',
    anchor: 'settings-import',
    keywords: 'importazione concorsi risposta A'
  },
  {
    label: 'Voce italiana per la lettura ad alta voce',
    cat: 'generale',
    anchor: 'settings-voice',
    keywords: 'sintesi vocale accento audio'
  },
  { label: 'AI integrata e modelli', cat: 'ai', anchor: 'settings-builtin-ai', keywords: 'qwen gguf locale scheda video' },
  {
    label: 'Cartella dei modelli AI',
    cat: 'ai',
    anchor: 'settings-models-folder',
    keywords: 'modelli file gguf aggiungere manualmente catalogo'
  },
  {
    label: 'Catalogo dei modelli da scaricare',
    cat: 'ai',
    anchor: 'settings-models-folder',
    keywords: 'json elenco modelli aggiungi download'
  },
  { label: 'Provider AI cloud e chiavi', cat: 'ai', anchor: 'settings-ai', keywords: 'api key openai anthropic gemini ollama lm studio' },
  { label: 'Modalità offline', cat: 'ai', anchor: 'settings-ai', keywords: 'internet rete privacy' },
  { label: 'Servizi di ricerca delle fonti', cat: 'ricerca', anchor: 'settings-search', keywords: 'wikipedia brave web fonti chiave' },
  {
    label: 'Cartella dati e versione portatile',
    cat: 'dati',
    anchor: 'settings-data',
    keywords: 'percorso portable chiavetta QUESITA-data database'
  },
  { label: 'Copie di sicurezza e ripristino', cat: 'dati', anchor: 'settings-backup', keywords: 'backup onedrive esporta ripristina' },
  { label: 'Cancella dati', cat: 'dati', anchor: 'settings-clear', keywords: 'elimina azzera statistiche quiz' },
  { label: 'Versione e informazioni su QUESITA', cat: 'info', anchor: 'settings-info', keywords: 'about novità build commit licenza' }
]

const SECTION_CATEGORY: Record<string, { cat: CategoryId; anchor?: string }> = {
  generale: { cat: 'generale' },
  ai: { cat: 'ai' },
  modelli: { cat: 'ai', anchor: 'settings-models-folder' },
  ricerca: { cat: 'ricerca' },
  dati: { cat: 'dati' },
  backup: { cat: 'dati', anchor: 'settings-backup' },
  info: { cat: 'info' }
}

const LAST_CATEGORY_KEY = 'quesita.settings.category'

function readLastCategory(): CategoryId {
  try {
    const v = localStorage.getItem(LAST_CATEGORY_KEY)
    if (v && CATEGORIES.some((c) => c.id === v)) return v as CategoryId
  } catch {
    // Archivio del browser non disponibile: si parte da Generale.
  }
  return 'generale'
}

const THEME_LABEL = { system: 'Come il sistema', light: 'Chiaro', dark: 'Scuro', contrast: 'Alto contrasto' } as const

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

export function SettingsPage({ onThemeChange, section }: { onThemeChange: (t: AppSettings['theme']) => void; section?: string }) {
  const [cat, setCat] = useState<CategoryId>(() => (section && SECTION_CATEGORY[section]?.cat) || readLastCategory())
  const [query, setQuery] = useState('')
  const [jump, setJump] = useState<string | null>(section ? (SECTION_CATEGORY[section]?.anchor ?? null) : null)
  useEffect(() => {
    const target = section ? SECTION_CATEGORY[section] : undefined
    if (!target) return
    setCat(target.cat)
    setJump(target.anchor ?? null)
  }, [section])
  useEffect(() => {
    try {
      localStorage.setItem(LAST_CATEGORY_KEY, cat)
    } catch {
      // Non essenziale.
    }
  }, [cat])
  // Porta alla voce scelta (da ricerca o da un collegamento) dopo che la categoria è comparsa.
  useEffect(() => {
    if (!jump) {
      // Cambio di categoria con la pagina scorsa in basso: si torna all'inizio del contenuto.
      const el = document.querySelector('.settings-content')
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' })
      return
    }
    let tries = 0
    const id = setInterval(() => {
      const el = document.getElementById(jump)
      if (el || ++tries > 20) {
        clearInterval(id)
        if (el) {
          el.scrollIntoView({ block: 'start', behavior: 'smooth' })
          el.classList.add('settings-flash')
          setTimeout(() => el.classList.remove('settings-flash'), 1600)
        }
        setJump(null)
      }
    }, 100)
    return () => clearInterval(id)
  }, [jump, cat])
  const go = (c: CategoryId, anchor?: string) => {
    setCat(c)
    setJump(anchor ?? null)
    setQuery('')
  }
  const results = useMemo(() => {
    const q = norm(query.trim())
    if (!q) return []
    const words = q.split(/\s+/)
    return SETTINGS_INDEX.filter((e) => {
      const hay = norm(`${e.label} ${e.keywords} ${CATEGORIES.find((c) => c.id === e.cat)!.label}`)
      return words.every((w) => hay.includes(w))
    })
  }, [query])
  const toast = useToast()
  const info = useLoad(() => call('appInfo'), [])
  const settings = useLoad(() => call('getSettings'), [])
  const backups = useLoad(() => call('listBackups'), [])
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  const askRestore = (c: { name: string; questions: number; panieri: number; schemaVersion: number }) =>
    setConfirm({
      title: 'Ripristinare questa copia?',
      confirmLabel: 'Ripristina e riavvia',
      danger: true,
      message: (
        <>
          <p>
            La copia <code>{c.name}</code> contiene {plural(c.questions, 'domanda', 'domande')} in {plural(c.panieri, 'paniere', 'panieri')}{' '}
            (schema v{c.schemaVersion}).
          </p>
          <p>
            I dati attuali verranno sostituiti. Prima del ripristino QUESITA salva comunque una copia dello stato attuale, che troverai in
            questo elenco. L’app si riavvierà.
          </p>
        </>
      ),
      run: async () => {
        await call('backupRestore', c.name)
      }
    })

  const inspectAndAsk = async (name: string) => {
    try {
      const c = await call('backupInspect', name)
      if (!c.ok) toast(c.problem ?? 'Copia non utilizzabile', 'error')
      else askRestore(c)
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  const update = async (patch: Partial<AppSettings>) => {
    try {
      const s = await call('updateSettings', patch)
      if (patch.theme) onThemeChange(s.theme)
      settings.reload()
      toast('Impostazione salvata')
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <div className="settings-page">
        <PageHeader
          title="Impostazioni"
          subtitle="Tutto QUESITA a portata di mano: scegli una categoria o cerca un’impostazione."
          icon="settings"
          tone="muted"
          help="dati"
        />

        <div className="settings-overview" aria-label="Riepilogo">
          <button type="button" className="ov-tile" onClick={() => go('generale', 'settings-theme')}>
            <span className="ov-icon ov-violet">
              <Icon
                name={
                  settings.data?.theme === 'dark'
                    ? 'moon'
                    : settings.data?.theme === 'light'
                      ? 'sun'
                      : settings.data?.theme === 'contrast'
                        ? 'contrast'
                        : 'monitor'
                }
                size={20}
              />
            </span>
            <span className="ov-text">
              <span className="ov-label">Tema</span>
              <span className="ov-value">{settings.data ? THEME_LABEL[settings.data.theme] : '…'}</span>
            </span>
          </button>
          <button type="button" className="ov-tile" onClick={() => go('ai', 'settings-builtin-ai')}>
            <span className="ov-icon ov-blue">
              <Icon name="ai" size={20} />
            </span>
            <span className="ov-text">
              <span className="ov-label">AI integrata</span>
              <span className="ov-value">
                {info.data ? (info.data.builtinAi.model ? info.data.builtinAi.model.replace(/\.gguf$/i, '') : 'Nessun modello') : '…'}
              </span>
            </span>
          </button>
          <button type="button" className="ov-tile" onClick={() => go('dati', 'settings-data')}>
            <span className="ov-icon ov-green">
              <Icon name="disk" size={20} />
            </span>
            <span className="ov-text">
              <span className="ov-label">Dati</span>
              <span className="ov-value">
                {info.data
                  ? info.data.paths.mode === 'portable-accanto-exe'
                    ? 'Portatile, accanto all’app'
                    : info.data.paths.mode === 'variabile-ambiente'
                      ? 'Personalizzata'
                      : 'Profilo utente'
                  : '…'}
              </span>
            </span>
          </button>
          <button type="button" className="ov-tile" onClick={() => go('dati', 'settings-backup')}>
            <span className="ov-icon ov-amber">
              <Icon name="backup" size={20} />
            </span>
            <span className="ov-text">
              <span className="ov-label">Ultima copia</span>
              <span className="ov-value">
                {backups.data ? (backups.data[0] ? formatDateTime(backups.data[0].createdAt) : 'Nessuna') : '…'}
              </span>
            </span>
          </button>
          <button type="button" className="ov-tile" onClick={() => go('info')}>
            <span className="ov-icon ov-slate">
              <BrandMark size={20} />
            </span>
            <span className="ov-text">
              <span className="ov-label">Versione</span>
              <span className="ov-value">{info.data ? info.data.version : '…'}</span>
            </span>
          </button>
        </div>

        <div className="settings-layout">
          <nav className="settings-nav" aria-label="Categorie delle impostazioni">
            <div className="settings-search">
              <Icon name="search" size={16} />
              <input
                type="search"
                placeholder="Cerca un’impostazione…"
                aria-label="Cerca un’impostazione"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && results[0]) go(results[0].cat, results[0].anchor)
                  if (e.key === 'Escape') setQuery('')
                }}
              />
            </div>
            {query.trim() ? (
              results.length ? (
                <ul className="settings-results">
                  {results.map((r) => (
                    <li key={r.label}>
                      <button type="button" onClick={() => go(r.cat, r.anchor)}>
                        <Icon name={CATEGORIES.find((c) => c.id === r.cat)!.icon} size={16} />
                        <span>
                          <span className="sr-label">{r.label}</span>
                          <span className="sr-cat">{CATEGORIES.find((c) => c.id === r.cat)!.label}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small settings-noresult">Nessuna impostazione trovata.</p>
              )
            ) : (
              <ul className="settings-cats">
                {CATEGORIES.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={cat === c.id ? 'active' : ''}
                      aria-current={cat === c.id ? 'page' : undefined}
                      onClick={() => go(c.id)}
                    >
                      <span className="sc-icon">
                        <Icon name={c.icon} size={18} />
                      </span>
                      <span className="sc-text">
                        <span className="sc-label">{c.label}</span>
                        <span className="sc-hint">{c.hint}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </nav>

          <div className="settings-content">
            {cat === 'generale' && (
              <>
                <div id="settings-theme" />
                <Section title="Aspetto" icon="eye">
                  <LoadState state={settings}>
                    {(s) => (
                      <fieldset className="theme-picker">
                        <legend>Tema</legend>
                        {(
                          [
                            ['system', 'Come il sistema', 'monitor'],
                            ['light', 'Chiaro', 'sun'],
                            ['dark', 'Scuro', 'moon'],
                            ['contrast', 'Alto contrasto', 'contrast']
                          ] as const
                        ).map(([value, label, icon]) => (
                          <label key={value} className={`theme-card theme-card-${value}${s.theme === value ? ' active' : ''}`}>
                            <input type="radio" name="theme" checked={s.theme === value} onChange={() => update({ theme: value })} />
                            <span className="theme-preview" aria-hidden="true">
                              <span className="tp-side" />
                              <span className="tp-body">
                                <span className="tp-line" />
                                <span className="tp-line short" />
                              </span>
                            </span>
                            <span className="theme-card-label">
                              <Icon name={icon} size={16} />
                              {label}
                            </span>
                          </label>
                        ))}
                      </fieldset>
                    )}
                  </LoadState>
                </Section>

                <div id="settings-reminders" />
                <Section title="Promemoria" icon="bell">
                  <LoadState state={settings}>
                    {(st) => (
                      <div className="settings-block">
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={st.examReminders}
                            onChange={(e) => void update({ examReminders: e.target.checked })}
                          />
                          Mostra una notifica di Windows per gli esami in arrivo e per gli impegni del giorno
                        </label>
                        <div className="chip-row" role="group" aria-label="Giorni prima dell’esame">
                          <span className="muted small">Avvisami</span>
                          {[14, 7, 3, 1, 0].map((d) => {
                            const on = st.reminderDays.includes(d)
                            return (
                              <button
                                key={d}
                                type="button"
                                className={`chip${on ? ' chip-on' : ''}`}
                                aria-pressed={on}
                                disabled={!st.examReminders || (!on && st.reminderDays.length >= 6)}
                                onClick={() =>
                                  void update({
                                    reminderDays: on
                                      ? st.reminderDays.filter((x) => x !== d)
                                      : [...st.reminderDays, d].sort((a, b) => b - a)
                                  })
                                }
                              >
                                {d === 0 ? 'il giorno stesso' : d === 1 ? '1 giorno prima' : `${d} giorni prima`}
                              </button>
                            )
                          })}
                        </div>
                        <p className="muted small">
                          Le notifiche compaiono mentre QUESITA è aperta (anche ridotta a icona). Ogni avviso viene mostrato una sola volta.
                          Per webinar e impegni puoi scegliere un anticipo (per esempio 15 minuti prima) direttamente nell’impegno.
                        </p>
                      </div>
                    )}
                  </LoadState>
                </Section>

                <div id="settings-import" />
                <Section title="Importazione" icon="upload">
                  <LoadState state={settings}>
                    {(st) => (
                      <div className="settings-block">
                        <fieldset className="kind-switch">
                          <legend>
                            Quando un file dice che la risposta esatta è sempre nella stessa posizione (es. «la risposta A è sempre quella
                            esatta»)
                          </legend>
                          {(
                            [
                              ['ask', 'Chiedimelo ogni volta'],
                              ['auto', 'Applicala da sola'],
                              ['never', 'Non applicarla mai']
                            ] as const
                          ).map(([v, label]) => (
                            <label key={v} className={`chip${st.answerRuleMode === v ? ' chip-active' : ''}`}>
                              <input
                                type="radio"
                                name="answer-rule"
                                checked={st.answerRuleMode === v}
                                onChange={() => void update({ answerRuleMode: v })}
                              />
                              {label}
                            </label>
                          ))}
                        </fieldset>
                        <p className="muted small">
                          Vale per le banche dati dei concorsi. Nei file che non lo dichiarano la regola non si applica mai da sola;
                          nell’anteprima puoi sempre attivarla o toglierla a mano.
                        </p>
                      </div>
                    )}
                  </LoadState>
                </Section>

                <div id="settings-voice" />
                <Section title="Lettura ad alta voce" icon="volume">
                  <VoiceCheck />
                </Section>
              </>
            )}

            {cat === 'dati' && (
              <>
                <div id="settings-data" />
                <Section title="Dati locali" icon="disk">
                  <LoadState state={info}>
                    {(i) => (
                      <>
                        <p>
                          Tutti i dati sono salvati solo su questo computer, separati dal programma: sostituire o aggiornare l’exe non li
                          cancella.
                        </p>
                        <dl className="kv">
                          <dt>Cartella dati</dt>
                          <dd>
                            <code>{i.paths.root}</code>
                          </dd>
                          <dt>Modalità</dt>
                          <dd>{MODE_LABEL[i.paths.mode]}</dd>
                          <dt>Database</dt>
                          <dd>
                            <code>{i.paths.database}</code>
                          </dd>
                          <dt>Versione</dt>
                          <dd>
                            QUESITA {i.version} · schema dati v{i.schemaVersion}
                          </dd>
                        </dl>
                        {i.paths.copiedFrom && (
                          <p className="banner banner-info" role="status">
                            <Icon name="ok" /> Versione portatile: al primo avvio i dati che avevi in <code>{i.paths.copiedFrom}</code> sono
                            stati copiati in questa cartella, accanto all’app. La copia originale non è stata toccata. I modelli AI (file
                            molto grandi) si possono copiare da Impostazioni › Intelligenza artificiale.
                          </p>
                        )}
                        {i.paths.portableFallback && (
                          <p className="banner banner-warn" role="status">
                            Non è stato possibile creare la cartella dati accanto all’app (<code>{i.paths.portableFallback}</code>): forse
                            il disco è protetto da scrittura. QUESITA usa la cartella del profilo utente.
                          </p>
                        )}
                        {i.lastOperation && (
                          <p className={`banner ${i.lastOperation.error ? 'banner-error' : 'banner-info'}`} role="status">
                            {i.lastOperation.error
                              ? `L’operazione non è riuscita: ${i.lastOperation.error}. I dati precedenti non sono stati modificati.`
                              : i.lastOperation.action === 'restore'
                                ? 'Copia ripristinata.'
                                : 'Tutti i dati sono stati cancellati.'}
                            {i.lastOperation.safetyBackup && (
                              <>
                                {' '}
                                Lo stato precedente è salvato in <code>{i.lastOperation.safetyBackup}</code>.
                              </>
                            )}
                          </p>
                        )}
                        {i.preMigrationBackup && (
                          <p className="banner banner-info">
                            I dati sono stati aggiornati al nuovo schema. Copia precedente salvata in <code>{i.preMigrationBackup}</code>.
                          </p>
                        )}
                        <div className="actions">
                          <button className="btn" onClick={() => call('openDataFolder').catch((e) => toast(errorMessage(e), 'error'))}>
                            <Icon name="folder" />
                            Apri la cartella dati
                          </button>
                        </div>
                      </>
                    )}
                  </LoadState>
                </Section>

                <div id="settings-backup" />
                <Section
                  title="Copie di sicurezza"
                  icon="backup"
                  actions={
                    <>
                      <button
                        className="btn"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true)
                          try {
                            const path = await call('exportDatabase')
                            if (path) toast('Copia esportata')
                          } catch (e) {
                            toast(errorMessage(e), 'error')
                          } finally {
                            setBusy(false)
                          }
                        }}
                      >
                        <Icon name="download" />
                        Esporta copia…
                      </button>
                      <button
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true)
                          try {
                            await call('createBackup')
                            toast('Copia di sicurezza creata')
                            backups.reload()
                          } catch (e) {
                            toast(errorMessage(e), 'error')
                          } finally {
                            setBusy(false)
                          }
                        }}
                      >
                        <Icon name="backup" />
                        Crea copia ora
                      </button>
                    </>
                  }
                >
                  <p className="muted">
                    QUESITA crea una copia automatica al primo avvio di ogni giorno e prima di ogni aggiornamento dello schema dati. Puoi
                    ripristinare una copia da questo elenco o da un file esterno: prima di sostituire i dati QUESITA salva sempre una copia
                    dello stato attuale.
                  </p>
                  <div className="actions">
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          const c = await call('backupImportFile')
                          if (!c) return
                          backups.reload()
                          if (!c.ok) toast(c.problem ?? 'Copia non utilizzabile', 'error')
                          else askRestore(c)
                        } catch (e) {
                          toast(errorMessage(e), 'error')
                        }
                      }}
                    >
                      <Icon name="fileUp" />
                      Ripristina da file…
                    </button>
                  </div>
                  <LoadState state={settings}>
                    {(s) => <MirrorBackup settings={s} onChanged={settings.reload} onRestore={(name) => void inspectAndAsk(name)} />}
                  </LoadState>
                  <LoadState state={settings}>
                    {(s) => (
                      <div className="field field-inline">
                        <label htmlFor="keep-backups">Copie automatiche da conservare</label>
                        <select id="keep-backups" value={s.keepBackups} onChange={(e) => update({ keepBackups: Number(e.target.value) })}>
                          {[3, 5, 10, 20, 30].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </LoadState>
                  <LoadState state={backups}>
                    {(list) =>
                      list.length === 0 ? (
                        <p className="muted">Nessuna copia presente.</p>
                      ) : (
                        <div className="table-scroll">
                          <table className="table">
                            <thead>
                              <tr>
                                <th scope="col">File</th>
                                <th scope="col">Tipo</th>
                                <th scope="col">Data</th>
                                <th scope="col">Dimensione</th>
                                <th scope="col">
                                  <span className="sr-only">Azioni</span>
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {list.map((b) => (
                                <tr key={b.file}>
                                  <td>
                                    <code>{b.name}</code>
                                  </td>
                                  <td>{BACKUP_KIND_LABEL[b.kind]}</td>
                                  <td>{formatDateTime(b.createdAt)}</td>
                                  <td>{formatSize(b.sizeBytes)}</td>
                                  <td>
                                    <button className="btn btn-small" onClick={() => void inspectAndAsk(b.name)}>
                                      <Icon name="history" />
                                      Ripristina
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )
                    }
                  </LoadState>
                </Section>

                <div id="settings-clear" />
                <Section title="Cancella dati" icon="trash">
                  <p className="muted">
                    Ogni cancellazione chiede conferma. Corsi, panieri e domande restano, salvo “Elimina tutti i dati”.
                  </p>
                  <ul className="plain-list clear-list">
                    {CLEAR_ITEMS.map((c) => (
                      <li key={c.what}>
                        <div>
                          <strong>{c.label}</strong>
                          <p className="muted small">{c.text}</p>
                        </div>
                        <button
                          className="btn"
                          onClick={() =>
                            setConfirm({
                              title: `Cancellare: ${c.label.toLowerCase()}?`,
                              message: <p>{c.text} L’operazione non si può annullare.</p>,
                              confirmLabel: 'Cancella',
                              danger: true,
                              run: async () => {
                                await call('dataClear', c.what)
                                toast('Dati cancellati')
                                info.reload()
                              }
                            })
                          }
                        >
                          <Icon name="trash" />
                          Cancella…
                        </button>
                      </li>
                    ))}
                    <li>
                      <div>
                        <strong>Elimina tutti i dati</strong>
                        <p className="muted small">
                          Cancella database, chiavi salvate e file archiviati, poi riavvia QUESITA vuota. Le copie di sicurezza restano, e
                          prima viene salvata una copia dello stato attuale.
                        </p>
                      </div>
                      <button
                        className="btn btn-danger"
                        onClick={() =>
                          setConfirm({
                            title: 'Eliminare tutti i dati?',
                            message: (
                              <p>
                                Corsi, panieri, domande, verifiche, quiz, chiavi API e file archiviati verranno eliminati. Resterà una copia
                                di sicurezza del database nella cartella dei backup. L’app si riavvierà.
                              </p>
                            ),
                            confirmLabel: 'Elimina tutto e riavvia',
                            danger: true,
                            run: async () => {
                              await call('dataDeleteAll')
                            }
                          })
                        }
                      >
                        <Icon name="trash" />
                        Elimina tutti i dati…
                      </button>
                    </li>
                  </ul>
                </Section>
              </>
            )}

            {cat === 'ai' && (
              <>
                <div id="settings-ai" />
                <AiSettingsSection />
              </>
            )}

            {cat === 'ricerca' && (
              <>
                <div id="settings-search" />
                <SearchSettingsSection />
              </>
            )}

            {cat === 'info' && (
              <>
                <div id="settings-info" />
                <Section title="Informazioni su QUESITA" icon="info">
                  <LoadState state={info}>
                    {(i) => {
                      const kind = !i.packaged
                        ? 'versione di sviluppo'
                        : i.portable
                          ? 'portatile (un solo file .exe)'
                          : 'installata o estratta da zip'
                      const built = i.build.date ? formatDateTime(i.build.date) : ''
                      const ai = i.builtinAi.model
                        ? `${i.builtinAi.model.replace(/\.gguf$/i, '')} · ${i.builtinAi.gpu === 'cpu' ? 'solo processore' : 'scheda video se disponibile'}`
                        : 'nessun modello scelto'
                      const lines = [
                        `QUESITA ${i.version} (${kind})`,
                        ...(built ? [`Compilata il ${built}${i.build.commit ? ` · ${i.build.commit}` : ''}`] : []),
                        `AI integrata: ${ai}`,
                        `Schema dati v${i.schemaVersion}`,
                        `Electron ${i.runtime.electron} · Chromium ${i.runtime.chrome} · Node.js ${i.runtime.node}`,
                        `${i.runtime.os} (${i.runtime.arch})`,
                        `Dati: ${MODE_LABEL[i.paths.mode]}`
                      ]
                      return (
                        <>
                          <div className="about">
                            <BrandMark size={44} />
                            <div>
                              <strong className="about-name">QUESITA {i.version}</strong>
                              <p className="muted small">
                                Domande, verifiche e quiz per lo studio universitario. Tutti i dati restano su questo computer.
                              </p>
                            </div>
                          </div>
                          <dl className="kv">
                            <dt>Versione</dt>
                            <dd>
                              {i.version} · {kind}
                            </dd>
                            {built && (
                              <>
                                <dt>Compilata</dt>
                                <dd>
                                  {built}
                                  {i.build.commit && (
                                    <>
                                      {' '}
                                      · <code>{i.build.commit}</code>
                                    </>
                                  )}
                                </dd>
                              </>
                            )}
                            <dt>AI integrata</dt>
                            <dd>{ai}</dd>
                            <dt>Cartella dati</dt>
                            <dd>
                              <code>{i.paths.root}</code>
                            </dd>
                            <dt>Schema dati</dt>
                            <dd>v{i.schemaVersion}</dd>
                            <dt>Componenti</dt>
                            <dd>
                              Electron {i.runtime.electron} · Chromium {i.runtime.chrome} · Node.js {i.runtime.node}
                            </dd>
                            <dt>Sistema</dt>
                            <dd>
                              {i.runtime.os} ({i.runtime.arch})
                            </dd>
                            <dt>Registro</dt>
                            <dd>
                              <code>{i.logFile}</code>
                            </dd>
                            <dt>Licenza</dt>
                            <dd>
                              Apache-2.0. Componenti: Electron, React, pdf.js, Tesseract (OCR), node-llama-cpp; i modelli Qwen3 hanno
                              licenza Apache-2.0.
                            </dd>
                          </dl>
                          <h4>Novità della versione 0.18</h4>
                          <ul className="small">
                            <li>
                              La versione portatile salva i dati nella cartella «QUESITA-data» accanto all’app (al primo avvio copia quelli
                              che c’erano già).
                            </li>
                            <li>Impostazioni rinnovate: categorie, ricerca e riepilogo in alto.</li>
                            <li>Cartella dei modelli AI visibile, con il catalogo dei modelli: «Aggiungi un modello» o modifica a mano nel Blocco note.</li>
                  <li>Impostazioni e menu che si adattano alla finestra ridotta.</li>
                          </ul>
                          <h4>Versione 0.17</h4>
                          <ul className="small">
                            <li>
                              «Trova le risposte con l’AI» nella pagina del paniere: per le domande senza risposta cerca sul web e fa
                              scegliere all’AI la risposta, segnata come da controllare con le fonti.
                            </li>
                            <li>
                              AI integrata più affidabile nei pacchetti per Windows, lettura dei PDF scansionati (OCR) e «Sistema con l’AI
                              locale» migliorato.
                            </li>
                            <li>
                              Riconoscimento migliore di panieri e soluzioni: elenchi a) b) dentro le opzioni, codice e tabelle nelle
                              risposte aperte.
                            </li>
                          </ul>
                          <div className="actions">
                            <button
                              className="btn"
                              onClick={() =>
                                navigator.clipboard
                                  .writeText(lines.join('\n'))
                                  .then(() => toast('Informazioni copiate'))
                                  .catch(() => toast('Copia non riuscita', 'error'))
                              }
                            >
                              <Icon name="paperclip" />
                              Copia le informazioni
                            </button>
                          </div>
                        </>
                      )
                    }}
                  </LoadState>
                </Section>
              </>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? null}
        confirmLabel={confirm?.confirmLabel ?? 'Conferma'}
        danger={confirm?.danger}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          try {
            await confirm?.run()
          } catch (e) {
            toast(errorMessage(e), 'error')
          } finally {
            setConfirm(null)
          }
        }}
      />
    </>
  )
}
