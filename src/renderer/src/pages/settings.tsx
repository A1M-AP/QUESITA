import { useState, type ReactNode } from 'react'
import type { AppSettings } from '../../../core/settings'
import { call, errorMessage } from '../api'
import { AiSettingsSection } from './ai'
import { SearchSettingsSection } from './search'
import { ConfirmDialog, LoadState, PageHeader, Section, formatDateTime, plural, useLoad, useToast } from '../components/ui'
import { Icon } from '../components/icons'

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
  { what: 'aiUsage', label: 'Statistiche d’uso dell’AI', text: 'Azzera il conteggio di richieste e token (anche quello del limite di oggi).' },
  { what: 'archive', label: 'File importati archiviati', text: 'Elimina le copie dei PDF e CSV conservate al momento dell’importazione.' }
] as const

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function SettingsPage({ onThemeChange }: { onThemeChange: (t: AppSettings['theme']) => void }) {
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
            La copia <code>{c.name}</code> contiene {plural(c.questions, 'domanda', 'domande')} in{' '}
            {plural(c.panieri, 'paniere', 'panieri')} (schema v{c.schemaVersion}).
          </p>
          <p>
            I dati attuali verranno sostituiti. Prima del ripristino QUESITA salva comunque una copia dello stato attuale, che
            troverai in questo elenco. L’app si riavvierà.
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
      <PageHeader title="Impostazioni" subtitle="Aspetto, dati locali, copie di sicurezza e intelligenza artificiale." icon="settings" tone="muted" help="dati" />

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

      <Section title="Promemoria" icon="bell">
        <LoadState state={settings}>
          {(st) => (
            <div className="settings-block">
              <label className="checkbox">
                <input type="checkbox" checked={st.examReminders} onChange={(e) => void update({ examReminders: e.target.checked })} />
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
                        void update({ reminderDays: on ? st.reminderDays.filter((x) => x !== d) : [...st.reminderDays, d].sort((a, b) => b - a) })
                      }
                    >
                      {d === 0 ? 'il giorno stesso' : d === 1 ? '1 giorno prima' : `${d} giorni prima`}
                    </button>
                  )
                })}
              </div>
              <p className="muted small">Le notifiche compaiono mentre QUESITA è aperta (anche ridotta a icona). Ogni avviso viene mostrato una sola volta.</p>
            </div>
          )}
        </LoadState>
      </Section>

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
                <button
                  className="btn"
                  onClick={() => call('openDataFolder').catch((e) => toast(errorMessage(e), 'error'))}
                ><Icon name="folder" />
                  Apri la cartella dati
                </button>
              </div>
            </>
          )}
        </LoadState>
      </Section>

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
            ><Icon name="download" />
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
            ><Icon name="backup" />
              Crea copia ora
            </button>
          </>
        }
      >
        <p className="muted">
          QUESITA crea una copia automatica al primo avvio di ogni giorno e prima di ogni aggiornamento dello schema dati.
          Puoi ripristinare una copia da questo elenco o da un file esterno: prima di sostituire i dati QUESITA salva sempre una copia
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
          ><Icon name="fileUp" />
            Ripristina da file…
          </button>
        </div>
        <LoadState state={settings}>
          {(s) => (
            <div className="field field-inline">
              <label htmlFor="keep-backups">Copie automatiche da conservare</label>
              <select
                id="keep-backups"
                value={s.keepBackups}
                onChange={(e) => update({ keepBackups: Number(e.target.value) })}
              >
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
                        <button className="btn btn-small" onClick={() => void inspectAndAsk(b.name)}><Icon name="history" />
                          Ripristina
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </LoadState>
      </Section>

      <AiSettingsSection />

      <SearchSettingsSection />

      <Section title="Cancella dati" icon="trash">
        <p className="muted">Ogni cancellazione chiede conferma. Corsi, panieri e domande restano, salvo “Elimina tutti i dati”.</p>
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
              ><Icon name="trash" />
                Cancella…
              </button>
            </li>
          ))}
          <li>
            <div>
              <strong>Elimina tutti i dati</strong>
              <p className="muted small">
                Cancella database, chiavi salvate e file archiviati, poi riavvia QUESITA vuota. Le copie di sicurezza restano, e prima
                viene salvata una copia dello stato attuale.
              </p>
            </div>
            <button
              className="btn btn-danger"
              onClick={() =>
                setConfirm({
                  title: 'Eliminare tutti i dati?',
                  message: (
                    <p>
                      Corsi, panieri, domande, verifiche, quiz, chiavi API e file archiviati verranno eliminati. Resterà una copia di
                      sicurezza del database nella cartella dei backup. L’app si riavvierà.
                    </p>
                  ),
                  confirmLabel: 'Elimina tutto e riavvia',
                  danger: true,
                  run: async () => {
                    await call('dataDeleteAll')
                  }
                })
              }
            ><Icon name="trash" />
              Elimina tutti i dati…
            </button>
          </li>
        </ul>
      </Section>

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
