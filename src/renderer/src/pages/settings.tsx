import { useState } from 'react'
import type { AppSettings } from '../../../core/settings'
import { call, errorMessage } from '../api'
import { LoadState, PageHeader, Section, formatDateTime, useLoad, useToast } from '../components/ui'

const MODE_LABEL = {
  'profilo-utente': 'Cartella del profilo utente (predefinita)',
  'portable-accanto-exe': 'Cartella QUESITA-data accanto all’exe (modalità chiavetta)',
  'variabile-ambiente': 'Indicata dalla variabile QUESITA_DATA_DIR'
} as const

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
      <PageHeader title="Impostazioni" />

      <Section title="Aspetto">
        <LoadState state={settings}>
          {(s) => (
            <fieldset className="kind-switch">
              <legend>Tema</legend>
              {(
                [
                  ['system', 'Come il sistema'],
                  ['light', 'Chiaro'],
                  ['dark', 'Scuro']
                ] as const
              ).map(([value, label]) => (
                <label key={value} className={`chip${s.theme === value ? ' chip-active' : ''}`}>
                  <input type="radio" name="theme" checked={s.theme === value} onChange={() => update({ theme: value })} />
                  {label}
                </label>
              ))}
            </fieldset>
          )}
        </LoadState>
      </Section>

      <Section title="Dati locali">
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
              {i.preMigrationBackup && (
                <p className="banner banner-info">
                  I dati sono stati aggiornati al nuovo schema. Copia precedente salvata in <code>{i.preMigrationBackup}</code>.
                </p>
              )}
              <div className="actions">
                <button
                  className="btn"
                  onClick={() => call('openDataFolder').catch((e) => toast(errorMessage(e), 'error'))}
                >
                  Apri la cartella dati
                </button>
              </div>
            </>
          )}
        </LoadState>
      </Section>

      <Section
        title="Copie di sicurezza"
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
              Crea copia ora
            </button>
          </>
        }
      >
        <p className="muted">
          QUESITA crea una copia automatica al primo avvio di ogni giorno e prima di ogni aggiornamento dello schema dati.
          Per ripristinare una copia segui la procedura nel README (sezione “Ripristino”).
        </p>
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
                  </tr>
                </thead>
                <tbody>
                  {list.map((b) => (
                    <tr key={b.file}>
                      <td>
                        <code>{b.name}</code>
                      </td>
                      <td>{b.kind}</td>
                      <td>{formatDateTime(b.createdAt)}</td>
                      <td>{formatSize(b.sizeBytes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          }
        </LoadState>
      </Section>

      <Section title="Funzioni AI">
        <p className="muted">
          Non ancora disponibili in questa versione. Provider, privacy e controllo dei costi verranno configurati qui nelle
          prossime milestone. Nessun dato viene inviato in rete.
        </p>
      </Section>
    </>
  )
}
