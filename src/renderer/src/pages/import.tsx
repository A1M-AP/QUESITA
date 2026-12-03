/**
 * Importazione da CSV e PDF: scelta del file, anteprima con revisione, conferma.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { optionLetter, type QuestionKind } from '../../../core/model'
import type { CsvRole, ImportCandidate } from '../../../core/import/types'
import { call, errorMessage } from '../api'
import {
  ConfirmDialog,
  EmptyState,
  LoadState,
  PageHeader,
  Section,
  formatDateTime,
  plural,
  useFileDrop,
  useLoad,
  useToast
} from '../components/ui'
import { useNav } from '../nav'
import { Icon } from '../components/icons'

type ImportView = Awaited<ReturnType<typeof call<'importGet'>>>

const ROLE_LABEL: Record<CsvRole, string> = {
  question: 'Domanda',
  option: 'Opzione',
  answer: 'Risposta corretta',
  notes: 'Note',
  kind: 'Tipo (aperta/multipla)',
  ignore: 'Ignora'
}

const SOURCE_LABEL: Record<ImportCandidate['answerSource'], string> = {
  marked: 'opzione marcata nel documento',
  answer_line: 'riga "Risposta" del documento',
  answer_key: 'chiave delle risposte del documento',
  inline: 'testo che segue la domanda',
  solutions_file: 'file delle soluzioni',
  csv_column: 'colonna del CSV',
  document_rule: 'regola del documento',
  none: ''
}

function confidenceLabel(c: number): { text: string; cls: string } {
  if (c >= 0.8) return { text: 'Estrazione affidabile', cls: 'tag-ok' }
  if (c >= 0.5) return { text: 'Da controllare', cls: 'tag-warn' }
  return { text: 'Incerta', cls: 'tag-error' }
}

function sourceRefText(kind: 'csv' | 'pdf', c: ImportCandidate): string {
  if (kind === 'csv') return c.source.line ? `riga ${c.source.line}` : ''
  return [c.source.page ? `pag. ${c.source.page}` : '', c.source.section ?? '', c.source.number ? `n. ${c.source.number}` : '']
    .filter(Boolean)
    .join(' · ')
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------

const pathText = (...parts: string[]) => parts.filter(Boolean).join(' › ')

export function ImportPage({ paniereId: initialPaniere }: { paniereId?: string }) {
  const nav = useNav()
  const toast = useToast()
  const courses = useLoad(() => call('listCourses'), [])
  const allPanieri = useLoad(() => call('listAllPanieri'), [])
  // Di base si crea un nuovo paniere: corso e materia sono facoltativi.
  const [mode, setMode] = useState<'new' | 'existing'>(initialPaniere ? 'existing' : 'new')
  const [newName, setNewName] = useState('')
  const [courseId, setCourseId] = useState('')
  const [subjectId, setSubjectId] = useState('')
  const [paniereId, setPaniereId] = useState(initialPaniere ?? '')
  const [archive, setArchive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const drafts = useLoad(() => call('importListDrafts'), [])
  const recent = useLoad(() => call('importListRecent'), [])
  const subjects = useLoad(async () => (courseId ? call('listSubjects', courseId) : []), [courseId])

  useEffect(() => {
    if (mode === 'existing' && !paniereId && allPanieri.data?.length === 0) setMode('new')
  }, [mode, paniereId, allPanieri.data])

  const ready = mode === 'new' || !!paniereId
  const drop = useFileDrop((paths) => void choose(paths[0]), ready && !busy)

  const choose = async (path?: string) => {
    setBusy(true)
    setError(null)
    let created: string | null = null
    try {
      let target = paniereId
      if (mode === 'new') {
        // Il paniere nasce subito; se non ha un nome prende quello del file.
        const p = await call('createPaniere', {
          name: newName.trim() || 'Nuovo paniere',
          subjectId: subjectId || null,
          courseId: courseId || null,
          description: ''
        })
        created = p.id
        target = p.id
      }
      const view = path ? await call('importFromPath', target, path, archive) : await call('importChooseFile', target, archive)
      if (!view) {
        if (created) await call('deletePaniere', created)
        return
      }
      if (created && !newName.trim()) {
        const name = view.batch.fileName.replace(/\.[^.]+$/, '').slice(0, 200) || 'Nuovo paniere'
        await call('updatePaniere', created, { name, subjectId: subjectId || null, courseId: courseId || null, description: '' })
      }
      toast('File letto: controlla l’anteprima')
      nav({ page: 'import-review', batchId: view.batch.id })
    } catch (e) {
      if (created) await call('deletePaniere', created).catch(() => {})
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Importa domande"
        icon="upload"
        tone="teal"
        help="importazione"
        subtitle="Da file CSV o PDF. Corso e materia sono facoltativi: puoi esercitarti anche su un paniere da solo."
      />

      <LoadState state={drafts}>
        {(list) =>
          list.length > 0 ? (
            <Section title="Importazioni da completare" icon="clock">
              <ul className="card-list">
                {list.map((d) => (
                  <li key={d.batch.id}>
                    <button className="card card-button" onClick={() => nav({ page: 'import-review', batchId: d.batch.id })}>
                      <span className="card-title">{d.batch.fileName}</span>
                      <span className="muted">{pathText(d.path.course, d.path.subject, d.path.paniere)}</span>
                      <span className="muted small">
                        {plural(d.count, 'domanda', 'domande')} · iniziata {formatDateTime(d.batch.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null
        }
      </LoadState>

      <Section title="Nuova importazione" icon="fileUp">
        <div className="editor">
          <div className="segmented" role="tablist" aria-label="Destinazione delle domande">
            <button role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')}>
              <Icon name="fileNew" /> Nuovo paniere
            </button>
            <button
              role="tab"
              aria-selected={mode === 'existing'}
              className={mode === 'existing' ? 'active' : ''}
              disabled={allPanieri.data?.length === 0}
              onClick={() => setMode('existing')}
            >
              <Icon name="layers" /> Paniere esistente
            </button>
          </div>
          {mode === 'new' ? (
            <div className="toolbar filters">
              <div className="grow">
                <label htmlFor="imp-name">Nome del paniere</label>
                <input
                  id="imp-name"
                  value={newName}
                  maxLength={200}
                  placeholder="Facoltativo: se lo lasci vuoto prende il nome del file"
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="imp-course">Corso (facoltativo)</label>
                <select
                  id="imp-course"
                  value={courseId}
                  onChange={(e) => {
                    setCourseId(e.target.value)
                    setSubjectId('')
                  }}
                >
                  <option value="">Nessuno</option>
                  {courses.data?.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="imp-subject">Materia (facoltativa)</label>
                <select id="imp-subject" value={subjectId} disabled={!courseId} onChange={(e) => setSubjectId(e.target.value)}>
                  <option value="">Nessuna</option>
                  {subjects.data?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="toolbar filters">
              <div className="grow">
                <label htmlFor="imp-paniere">Paniere di destinazione</label>
                <select id="imp-paniere" value={paniereId} onChange={(e) => setPaniereId(e.target.value)}>
                  <option value="">Scegli…</option>
                  {allPanieri.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {pathText(p.courseName, p.subjectName, p.name)} ({p.questionCount})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
          <label className="checkbox">
            <input type="checkbox" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
            Conserva una copia del file originale nella cartella dati di QUESITA
          </label>
          <div className="hint info-list">
            <p>
              <strong>PDF</strong>: domande numerate (“1.” o “1)”), opzioni con lettere (“a)”, “B.”). La risposta può essere
              marcata con <code>*</code> o ✓, indicata con “Risposta: B” o in una sezione “Soluzioni” in fondo. Le pagine
              scansionate vengono lette con il riconoscimento del testo (OCR) sul computer: ci vuole qualche secondo a pagina.
            </p>
            <p>
              <strong>CSV</strong>: una riga per domanda, con colonne come Domanda, A, B, C, D, Risposta, Note. Potrai
              scegliere il significato di ogni colonna.
            </p>
            <p>Il file viene letto solo su questo computer: nulla viene inviato in rete.</p>
          </div>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
          <div className={`dropzone${drop.over ? ' drop-over' : ''}${!ready ? ' dropzone-off' : ''}`} {...drop.props}>
            <Icon name="fileUp" size={28} />
            <p>
              {!ready
                ? 'Scegli prima il paniere di destinazione, poi trascina qui il file.'
                : drop.over
                  ? 'Rilascia il file per leggerlo'
                  : 'Trascina qui un file PDF o CSV, oppure'}
            </p>
            <button className="btn btn-primary" disabled={!ready || busy} onClick={() => void choose()}>
              <Icon name="fileUp" />
              {busy ? 'Lettura del file…' : 'Scegli il file…'}
            </button>
          </div>
        </div>
      </Section>

      <LoadState state={recent}>
        {(list) =>
          list.length > 0 ? (
            <Section title="Importazioni recenti" icon="history">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">File</th>
                    <th scope="col">Paniere</th>
                    <th scope="col">Data</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.batch.id}>
                      <td>{r.batch.fileName}</td>
                      <td className="muted">{pathText(r.path.subject, r.path.paniere)}</td>
                      <td className="muted nowrap">{r.batch.committedAt ? formatDateTime(r.batch.committedAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          ) : null
        }
      </LoadState>
    </>
  )
}

// ---------------------------------------------------------------------------
// Revisione
// ---------------------------------------------------------------------------

type Filter = 'all' | 'issues' | 'no_answer' | 'duplicates' | 'excluded'
const PAGE_SIZE = 40

export function ImportReviewPage({ batchId }: { batchId: string }) {
  const nav = useNav()
  const toast = useToast()
  const initial = useLoad(() => call('importGet', batchId), [batchId])
  const [view, setView] = useState<ImportView | null>(null)
  const [candidates, setCandidates] = useState<ImportCandidate[]>([])
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [result, setResult] = useState<Awaited<ReturnType<typeof call<'importCommit'>>> | null>(null)
  const [splitSections, setSplitSections] = useState(true)
  const [ruleLetter, setRuleLetter] = useState('A')
  const [ruleBusy, setRuleBusy] = useState(false)
  const version = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latest = useRef<ImportCandidate[]>([])

  useEffect(() => {
    if (initial.data) {
      setView(initial.data)
      setCandidates(initial.data.draft?.candidates ?? [])
      latest.current = initial.data.draft?.candidates ?? []
    }
  }, [initial.data])

  const save = useCallback(async () => {
    const sentVersion = version.current
    setSaveState('saving')
    try {
      const v = await call(
        'importUpdate',
        batchId,
        latest.current.map((c) => ({
          key: c.key,
          include: c.include,
          kind: c.kind,
          text: c.text,
          options: c.options,
          originalAnswerText: c.originalAnswerText,
          notes: c.notes,
          duplicateAction: c.duplicate?.action ?? null,
          edited: c.edited
        }))
      )
      // Applica il risultato solo se nel frattempo non ci sono state altre modifiche.
      if (version.current === sentVersion) {
        setView(v)
        setCandidates(v.draft?.candidates ?? [])
        latest.current = v.draft?.candidates ?? []
        setSaveState('saved')
      }
    } catch (e) {
      setSaveState('error')
      toast(errorMessage(e), 'error')
    }
  }, [batchId, toast])

  const change = useCallback(
    (key: string, patch: Partial<ImportCandidate>, isEdit = true) => {
      version.current++
      const next = latest.current.map((c) => (c.key === key ? { ...c, ...patch, edited: c.edited || isEdit } : c))
      latest.current = next
      setCandidates(next)
      setSaveState('pending')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void save(), 700)
    },
    [save]
  )

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const stats = useMemo(() => {
    const included = candidates.filter((c) => c.include)
    return {
      total: candidates.length,
      included: included.length,
      blocking: included.filter((c) => c.issues.some((i) => i.severity === 'error')).length,
      withIssues: candidates.filter((c) => c.issues.some((i) => i.severity !== 'info')).length,
      noAnswer: candidates.filter((c) => c.issues.some((i) => i.code === 'no_answer')).length,
      duplicates: candidates.filter((c) => c.duplicate).length,
      excluded: candidates.length - included.length
    }
  }, [candidates])

  const filtered = useMemo(() => {
    const indexed = candidates.map((c, i) => ({ c, i }))
    switch (filter) {
      case 'issues':
        return indexed.filter(({ c }) => c.issues.some((i) => i.severity !== 'info'))
      case 'no_answer':
        return indexed.filter(({ c }) => c.issues.some((i) => i.code === 'no_answer'))
      case 'duplicates':
        return indexed.filter(({ c }) => c.duplicate)
      case 'excluded':
        return indexed.filter(({ c }) => !c.include)
      default:
        return indexed
    }
  }, [candidates, filter])
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const [addingSolutions, setAddingSolutions] = useState(false)
  const addSolutions = async () => {
    setAddingSolutions(true)
    try {
      // Le modifiche in sospeso vanno salvate prima, altrimenti verrebbero perse.
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
        await save()
      }
      const v = await call('importAddSolutionsFile', batchId)
      if (v) {
        version.current++
        setView(v)
        setCandidates(v.draft?.candidates ?? [])
        latest.current = v.draft?.candidates ?? []
        setPage(0)
        const last = v.draft?.solutions?.at(-1)
        if (last) toast(`${plural(last.stats.answered, 'risposta aggiunta', 'risposte aggiunte')} dal file delle soluzioni`)
      }
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setAddingSolutions(false)
    }
  }

  const setRule = async (letter: string | null) => {
    setRuleBusy(true)
    try {
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
        await save()
      }
      const v = await call('importSetAnswerRule', batchId, letter)
      version.current++
      setView(v)
      setCandidates(v.draft?.candidates ?? [])
      latest.current = v.draft?.candidates ?? []
      toast(letter ? `Risposta ${letter} impostata come esatta dove mancava` : 'Regola tolta')
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setRuleBusy(false)
    }
  }

  const [aiRepair, setAiRepair] = useState<{ count: number; available: boolean } | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  useEffect(() => {
    if (!batchId || !view?.draft) return
    let alive = true
    call('importAiRepairCount', batchId)
      .then((r) => alive && setAiRepair(r))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [batchId, view])
  const runAiRepair = async () => {
    setAiBusy(true)
    try {
      if (timer.current) {
        clearTimeout(timer.current)
        timer.current = null
        await save()
      }
      const r = await call('importAiRepair', batchId)
      version.current++
      setView(r.view)
      setCandidates(r.view.draft?.candidates ?? [])
      latest.current = r.view.draft?.candidates ?? []
      toast(
        r.repaired
          ? `L’AI ha diviso ${plural(r.repaired, 'domanda', 'domande')} su ${r.tried}${r.rejected ? ` (${r.rejected} proposte scartate perché cambiavano il testo)` : ''}`
          : 'L’AI non ha trovato una divisione sicura: le domande restano come sono',
        r.repaired ? 'success' : 'error'
      )
    } catch (e) {
      toast(errorMessage(e), 'error')
    } finally {
      setAiBusy(false)
    }
  }

  const commit = async () => {
    setCommitting(true)
    setCommitError(null)
    try {
      if (timer.current) {
        clearTimeout(timer.current)
        await save()
      }
      const sections = view?.draft?.report.sections ?? []
      const r = await call('importCommit', batchId, { splitSections: splitSections && sections.length > 1 })
      setResult(r)
      toast(`${plural(r.summary.imported, 'domanda importata', 'domande importate')}`)
    } catch (e) {
      setCommitError(errorMessage(e))
    } finally {
      setCommitting(false)
    }
  }

  if (result && view) {
    return (
      <>
        <PageHeader title="Importazione completata" subtitle={view.batch.fileName} icon="ok" tone="success" />
        <div className="editor">
          <dl className="kv">
            <dt>Importate</dt>
            <dd>{result.summary.imported}</dd>
            <dt>Escluse</dt>
            <dd>{result.summary.excluded}</dd>
            <dt>Duplicati saltati</dt>
            <dd>{result.summary.duplicatesSkipped}</dd>
            <dt>Senza risposta</dt>
            <dd>{result.summary.withoutAnswer}</dd>
          </dl>
          {result.panieri.length > 0 && (
            <>
              <p>Le domande sono state divise per materia:</p>
              <ul className="split-result">
                {result.panieri.map((p) => (
                  <li key={p.id}>
                    <button className="link" onClick={() => nav({ page: 'paniere', id: p.id })}>
                      {p.name}
                    </button>{' '}
                    <span className="muted">· {plural(p.count, 'domanda', 'domande')}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="muted">
            Le risposte sono salvate come <strong>risposta originale</strong> trovata nel documento. Puoi controllarle nella
            pagina Verifiche.
          </p>
          <div className="form-actions">
            <button className="btn" onClick={() => nav({ page: 'import' })}><Icon name="fileUp" />
              Importa un altro file
            </button>
            <button className="btn btn-primary" onClick={() => nav({ page: 'paniere', id: view.batch.paniereId })}><Icon name="layers" />
              Vai al paniere
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <LoadState state={initial}>
      {() =>
        !view ? null : view.batch.status !== 'draft' ? (
          <EmptyState
            title="Importazione chiusa"
            text={view.batch.status === 'committed' ? 'Questa importazione è già stata completata.' : 'Questa importazione è stata annullata.'}
            action={
              <button className="btn" onClick={() => nav({ page: 'import' })}><Icon name="back" />
                Torna all’importazione
              </button>
            }
          />
        ) : (
          <>
            <PageHeader
              crumbs={[{ label: 'Importa', onClick: () => nav({ page: 'import' }) }]}
              title={view.batch.fileName}
              icon={view.batch.fileKind === 'csv' ? 'csv' : 'file'}
              tone="teal"
              help="importazione"
              subtitle={`${(view.batch.fileName.split('.').pop() ?? view.batch.fileKind).toUpperCase()} → ${[view.path.course, view.path.subject, view.path.paniere].filter(Boolean).join(' › ')}`}
              actions={
                <span className={`save-state save-${saveState}`} role="status" aria-live="polite">
                  {saveState === 'saved'
                    ? 'Bozza salvata'
                    : saveState === 'error'
                      ? 'Salvataggio non riuscito'
                      : 'Salvataggio…'}
                </span>
              }
            />

            <div className="report">
              {!!aiRepair?.count && (
                <div className="solutions-box rule-box">
                  <div>
                    <strong>
                      {plural(aiRepair.count, 'domanda ha', 'domande hanno')} una divisione incerta tra domanda, opzioni e risposta
                    </strong>
                    <p className="muted small">
                      {aiRepair.available
                        ? `L’AI locale (sul tuo computer, nessun dato esce) può proporre dove finisce la domanda e dove iniziano le risposte. Usa solo le parole del file: le proposte che cambiano il testo vengono scartate e non sceglie la risposta esatta.${aiRepair.count > 100 ? ' Ne sistema fino a 100 per volta.' : ''}`
                        : 'Per farle sistemare all’AI serve un’AI locale: scegli un modello in Impostazioni › AI › AI integrata. Puoi anche correggerle a mano qui sotto.'}
                    </p>
                  </div>
                  <button className="btn" onClick={() => void runAiRepair()} disabled={!aiRepair.available || aiBusy}>
                    <Icon name={aiBusy ? 'loading' : 'ai'} />
                    {aiBusy ? 'L’AI sta lavorando…' : 'Sistema con l’AI locale'}
                  </button>
                </div>
              )}
              {view.draft!.report.detectedAnswerRule && (
                <div className="banner banner-warn rule-ask" role="alert">
                  <div>
                    <strong>Il file dice che la risposta {view.draft!.report.detectedAnswerRule} è sempre quella esatta.</strong>
                    <p className="small">
                      Succede nelle banche dati dei concorsi. Se vale per questo file, la risposta {view.draft!.report.detectedAnswerRule} viene segnata
                      come esatta in {plural(candidates.filter((c) => c.kind === 'multiple_choice' && c.answerSource === 'none').length, 'domanda', 'domande')} senza altra
                      indicazione. Puoi cambiare il comportamento predefinito nelle Impostazioni.
                    </p>
                  </div>
                  <div className="rule-actions">
                    <button className="btn btn-primary" onClick={() => void setRule(view.draft!.report.detectedAnswerRule!)} disabled={ruleBusy}>
                      <Icon name="check" />
                      Sì, applicala
                    </button>
                    <button className="btn" onClick={() => void setRule(null)} disabled={ruleBusy}>
                      <Icon name="close" />
                      No
                    </button>
                  </div>
                </div>
              )}
              {!view.draft!.report.detectedAnswerRule && candidates.some((c) => c.kind === 'multiple_choice') && (
                <div className="solutions-box rule-box">
                  <div>
                    <strong>Risposta sempre nella stessa posizione</strong>
                    <p className="muted small">
                      {view.draft!.report.answerRule
                        ? `Applicata: la risposta ${view.draft!.report.answerRule} è segnata come esatta in tutte le domande senza un’altra indicazione. Nei quiz l’ordine delle opzioni viene comunque mescolato.`
                        : 'Nelle banche dati dei concorsi spesso la prima risposta (A) è sempre quella esatta. Attivala solo se il tuo file funziona così: vale per le domande senza un’altra risposta.'}
                    </p>
                  </div>
                  {view.draft!.report.answerRule ? (
                    <button className="btn" onClick={() => void setRule(null)} disabled={ruleBusy}>
                      <Icon name="close" />
                      Togli la regola
                    </button>
                  ) : (
                    <div className="rule-actions">
                      <select aria-label="Lettera sempre esatta" value={ruleLetter} onChange={(e) => setRuleLetter(e.target.value)}>
                        {['A', 'B', 'C', 'D', 'E'].map((l) => (
                          <option key={l}>{l}</option>
                        ))}
                      </select>
                      <button className="btn" onClick={() => void setRule(ruleLetter)} disabled={ruleBusy}>
                        <Icon name="check" />
                        La risposta {ruleLetter} è sempre esatta
                      </button>
                    </div>
                  )}
                </div>
              )}
              <dl className="stats">
                {[
                  ['Trovate', stats.total],
                  ['Selezionate', stats.included],
                  ['Con avvisi', stats.withIssues],
                  ['Senza risposta', stats.noAnswer],
                  ['Già presenti', stats.duplicates]
                ].map(([label, value]) => (
                  <div key={label} className="stat">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {view.batch.fileKind === 'pdf' && (
                <div className="solutions-box">
                  <div>
                    <strong>File delle soluzioni</strong>
                    <p className="muted small">
                      Se hai un documento con le risposte di questo paniere (PDF o testo), aggiungilo: le risposte vengono
                      associate per lezione e numero di domanda, controllando che il testo coincida. Le risposte già
                      presenti non vengono mai sostituite.
                    </p>
                  </div>
                  <button className="btn" onClick={() => void addSolutions()} disabled={addingSolutions}><Icon name="fileUp" />
                    {addingSolutions ? 'Lettura in corso…' : 'Aggiungi file delle soluzioni'}
                  </button>
                </div>
              )}
              {(view.draft!.report.sections?.length ?? 0) > 1 && (
                <fieldset className="kind-switch split-switch">
                  <legend>Materie trovate: {view.draft!.report.sections!.join(', ')}</legend>
                  <label className={`chip${splitSections ? ' chip-active' : ''}`}>
                    <input type="radio" name="split" checked={splitSections} onChange={() => setSplitSections(true)} />
                    Un paniere per materia
                  </label>
                  <label className={`chip${!splitSections ? ' chip-active' : ''}`}>
                    <input type="radio" name="split" checked={!splitSections} onChange={() => setSplitSections(false)} />
                    Tutto in “{view.path.paniere}”
                  </label>
                </fieldset>
              )}
              {view.draft!.report.pageCount > 0 && (
                <p className="muted small">{plural(view.draft!.report.pageCount, 'pagina letta', 'pagine lette')}</p>
              )}
              {view.draft!.report.notes.length > 0 && (
                <ul className="notes">
                  {view.draft!.report.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>

            {view.draft!.csv && (
              <CsvMapping
                view={view}
                onApplied={(v) => {
                  setView(v)
                  setCandidates(v.draft?.candidates ?? [])
                  latest.current = v.draft?.candidates ?? []
                  setPage(0)
                }}
              />
            )}

            <div className="toolbar review-toolbar" role="tablist" aria-label="Filtra le domande">
              {(
                [
                  ['all', `Tutte (${stats.total})`],
                  ['issues', `Con avvisi (${stats.withIssues})`],
                  ['no_answer', `Senza risposta (${stats.noAnswer})`],
                  ['duplicates', `Già presenti (${stats.duplicates})`],
                  ['excluded', `Escluse (${stats.excluded})`]
                ] as Array<[Filter, string]>
              ).map(([f, label]) => (
                <button
                  key={f}
                  role="tab"
                  aria-selected={filter === f}
                  className={`chip${filter === f ? ' chip-active' : ''}`}
                  onClick={() => {
                    setFilter(f)
                    setPage(0)
                  }}
                >
                  {label}
                </button>
              ))}
              <span className="spacer" />
              <button
                className="btn btn-small"
                onClick={() => {
                  for (const { c } of filtered) if (!c.include && !c.issues.some((i) => i.severity === 'error')) change(c.key, { include: true }, false)
                }}
              >
                <Icon name="check" />
                Includi tutte quelle visibili
              </button>
              <button
                className="btn btn-small"
                onClick={() => {
                  for (const { c } of filtered) if (c.include) change(c.key, { include: false }, false)
                }}
              >
                <Icon name="minus" />
                Escludi tutte quelle visibili
              </button>
            </div>

            {visible.length === 0 ? (
              <p className="muted">Nessuna domanda in questo filtro.</p>
            ) : (
              <ol className="candidates">
                {visible.map(({ c, i }) => (
                  <CandidateCard key={c.key} index={i} c={c} fileKind={view.batch.fileKind} onChange={change} />
                ))}
              </ol>
            )}

            {pages > 1 && (
              <nav className="pager" aria-label="Pagine dell’anteprima">
                <button className="btn btn-small" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><Icon name="back" />
                  Precedenti
                </button>
                <span className="muted">
                  Pagina {page + 1} di {pages}
                </span>
                <button className="btn btn-small" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}><Icon name="next" />
                  Successive
                </button>
              </nav>
            )}

            <div className="sticky-actions">
              <div>
                {stats.blocking > 0 ? (
                  <span className="error-text">
                    {plural(stats.blocking, 'domanda selezionata ha', 'domande selezionate hanno')} problemi da risolvere.
                  </span>
                ) : (
                  <span className="muted">
                    Verranno importate {plural(stats.included, 'domanda', 'domande')} su {stats.total}.
                  </span>
                )}
                {commitError && (
                  <p className="error-text" role="alert">
                    {commitError}
                  </p>
                )}
              </div>
              <div className="actions">
                <button className="btn btn-danger-ghost" onClick={() => setConfirmCancel(true)} disabled={committing}><Icon name="close" />
                  Annulla importazione
                </button>
                <button
                  className="btn btn-primary"
                  disabled={committing || stats.included === 0 || stats.blocking > 0}
                  onClick={commit}
                >
                  <Icon name={committing ? 'loading' : 'upload'} className={committing ? 'spin' : undefined} />
                  {committing ? 'Importazione…' : `Importa ${plural(stats.included, 'domanda', 'domande')}`}
                </button>
              </div>
            </div>

            <ConfirmDialog
              open={confirmCancel}
              title="Annullare l’importazione?"
              danger
              confirmLabel="Annulla importazione"
              message={<p>La bozza e le modifiche fatte nell’anteprima verranno scartate. Nessuna domanda è stata ancora salvata.</p>}
              onCancel={() => setConfirmCancel(false)}
              onConfirm={async () => {
                if (timer.current) clearTimeout(timer.current)
                await call('importCancel', batchId)
                toast('Importazione annullata')
                nav({ page: 'import' })
              }}
            />
          </>
        )
      }
    </LoadState>
  )
}

function CsvMapping({ view, onApplied }: { view: ImportView; onApplied: (v: ImportView) => void }) {
  const csv = view.draft!.csv!
  const toast = useToast()
  const [roles, setRoles] = useState<CsvRole[]>(csv.roles)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const changed = roles.join() !== csv.roles.join()
  const anyEdited = view.draft!.candidates.some((c) => c.edited)

  const apply = async () => {
    setError(null)
    try {
      const v = await call('importSetCsvRoles', view.batch.id, roles)
      onApplied(v)
      toast('Mappatura applicata')
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Section title="Colonne del CSV" icon="csv">
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              {csv.headers.map((h, i) => (
                <th key={i} scope="col">
                  <span className="sr-only">Significato della colonna </span>
                  {h}
                  <select
                    aria-label={`Significato della colonna ${h}`}
                    value={roles[i]}
                    onChange={(e) => setRoles((r) => r.map((x, j) => (j === i ? (e.target.value as CsvRole) : x)))}
                  >
                    {(Object.keys(ROLE_LABEL) as CsvRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {csv.rows.slice(0, 3).map((row, r) => (
              <tr key={r}>
                {csv.headers.map((_, i) => (
                  <td key={i} className="small">
                    {(row[i] ?? '').slice(0, 80)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button className="btn" disabled={!changed} onClick={() => (anyEdited ? setConfirm(true) : void apply())}><Icon name="check" />
          Applica la mappatura
        </button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Applicare la nuova mappatura?"
        confirmLabel="Applica"
        message={<p>Le domande verranno rilette dal file: le modifiche fatte nell’anteprima andranno perse.</p>}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          await apply()
          setConfirm(false)
        }}
      />
    </Section>
  )
}

function CandidateCard({
  c,
  index,
  fileKind,
  onChange
}: {
  c: ImportCandidate
  index: number
  fileKind: 'csv' | 'pdf'
  onChange: (key: string, patch: Partial<ImportCandidate>, isEdit?: boolean) => void
}) {
  const conf = confidenceLabel(c.confidence)
  const errors = c.issues.filter((i) => i.severity === 'error')
  const set = (patch: Partial<ImportCandidate>) => onChange(c.key, patch)
  const setKind = (kind: QuestionKind) =>
    set(
      kind === 'open'
        ? { kind, options: [] }
        : { kind, options: c.options.length >= 2 ? c.options : [...c.options, { text: '', isOriginalCorrect: false }, { text: '', isOriginalCorrect: false }].slice(0, Math.max(2, c.options.length)), originalAnswerText: '' }
    )
  const id = `cand-${c.key}`

  return (
    <li className={`candidate${c.include ? '' : ' candidate-excluded'}${errors.length && c.include ? ' candidate-error' : ''}`}>
      <div className="candidate-head">
        <label className="checkbox">
          <input type="checkbox" checked={c.include} onChange={(e) => onChange(c.key, { include: e.target.checked }, false)} />
          <span>
            <strong>#{index + 1}</strong> {c.include ? 'Da importare' : 'Esclusa'}
          </span>
        </label>
        <span className="muted small">{sourceRefText(fileKind, c)}</span>
        <span className={`tag ${conf.cls}`} title={`Affidabilità dell’estrazione: ${Math.round(c.confidence * 100)}%`}>
          {conf.text}
        </span>
        {c.edited && <span className="tag tag-neutral">Modificata da te</span>}
      </div>

      {c.issues.length > 0 && (
        <ul className="issues">
          {c.issues.map((iss, k) => (
            <li key={k} className={`issue issue-${iss.severity}`}>
              {iss.message}
            </li>
          ))}
        </ul>
      )}

      {c.duplicate && (
        <div className="duplicate">
          <p>
            <strong>Già presente nel paniere:</strong> “{c.duplicate.text.slice(0, 200)}”
            {c.duplicate.existingAnswer ? ` — risposta salvata: ${c.duplicate.existingAnswer}` : ' — nessuna risposta salvata'}
          </p>
          <fieldset className="kind-switch">
            <legend className="sr-only">Cosa fare con il duplicato</legend>
            {(
              [
                ['skip', 'Mantieni solo quella esistente'],
                ['import', 'Importa anche questa come nuova']
              ] as const
            ).map(([a, label]) => (
              <label key={a} className={`chip${c.duplicate!.action === a ? ' chip-active' : ''}`}>
                <input
                  type="radio"
                  name={`dup-${c.key}`}
                  checked={c.duplicate!.action === a}
                  onChange={() => onChange(c.key, { duplicate: { ...c.duplicate!, action: a }, include: a === 'import' }, false)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <p className="hint">La domanda esistente non viene mai modificata dall’importazione.</p>
        </div>
      )}

      <div className="candidate-body">
        <fieldset className="kind-switch">
          <legend className="sr-only">Tipo di domanda</legend>
          {(['multiple_choice', 'open'] as const).map((k) => (
            <label key={k} className={`chip chip-small${c.kind === k ? ' chip-active' : ''}`}>
              <input type="radio" name={`kind-${c.key}`} checked={c.kind === k} onChange={() => setKind(k)} />
              {k === 'multiple_choice' ? 'Scelta multipla' : 'Aperta'}
            </label>
          ))}
        </fieldset>
        <label htmlFor={`${id}-text`} className="sr-only">
          Testo della domanda
        </label>
        <textarea id={`${id}-text`} rows={Math.min(6, Math.max(2, Math.ceil(c.text.length / 90)))} value={c.text} onChange={(e) => set({ text: e.target.value })} />

        {c.kind === 'multiple_choice' ? (
          <ol className="option-list">
            {c.options.map((o, k) => (
              <li key={k} className="option-row">
                <span className="option-letter" aria-hidden="true">
                  {optionLetter(k)}
                </span>
                <input
                  aria-label={`Opzione ${optionLetter(k)} della domanda ${index + 1}`}
                  value={o.text}
                  onChange={(e) => set({ options: c.options.map((x, j) => (j === k ? { ...x, text: e.target.value } : x)) })}
                />
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={o.isOriginalCorrect}
                    onChange={(e) =>
                      set({ options: c.options.map((x, j) => (j === k ? { ...x, isOriginalCorrect: e.target.checked } : x)) })
                    }
                  />
                  Corretta secondo la fonte
                </label>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  disabled={c.options.length <= 2}
                  onClick={() => set({ options: c.options.filter((_, j) => j !== k) })}
                ><Icon name="trash" />
                  Rimuovi
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                className="btn btn-small"
                disabled={c.options.length >= 26}
                onClick={() => set({ options: [...c.options, { text: '', isOriginalCorrect: false }] })}
              ><Icon name="plus" />
                Aggiungi opzione
              </button>
            </li>
          </ol>
        ) : (
          <>
            <label htmlFor={`${id}-answer`} className="small">
              Risposta originale
            </label>
            <textarea id={`${id}-answer`} rows={2} value={c.originalAnswerText} onChange={(e) => set({ originalAnswerText: e.target.value })} />
          </>
        )}
        <p className="hint">
          {c.extractedAnswer
            ? `Risposta trovata nel file: ${c.extractedAnswer.length > 120 ? `${c.extractedAnswer.slice(0, 120)}…` : c.extractedAnswer} (${SOURCE_LABEL[c.answerSource] || 'file'}).`
            : 'Nel file non è indicata una risposta.'}
          {c.edited && c.extractedAnswer !== undefined && ' La risposta trovata nel file resta registrata anche se la modifichi.'}
        </p>
      </div>
    </li>
  )
}
