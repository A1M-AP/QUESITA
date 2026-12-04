/**
 * Pagine di organizzazione: corsi, materie (con esami e panieri) e panieri.
 */
import { useEffect, useState } from 'react'
import type { AiAnswersStatus } from '../../../shared/api'
import type { Course, DeleteImpact, Exam, Subject } from '../../../core/model'
import { call } from '../api'
import { ExamModal, NameDescriptionModal, impactText } from '../components/forms'
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  LoadState,
  PageHeader,
  Section,
  formatDate,
  plural,
  useLoad,
  useToast
} from '../components/ui'
import { useNav } from '../nav'
import { QuestionTable } from './questions'
import { ExportMenu } from '../components/export'
import { Icon, IconBadge } from '../components/icons'
import { LessonsSection } from './lessons'
import { loadPaniereContext, PaniereGrid, PaniereModal, paniereCrumbs } from './panieri'

type Editing<T> = { mode: 'new' } | { mode: 'edit'; item: T } | null

/** Stato condiviso per la conferma di eliminazione con riepilogo delle conseguenze. */
function useDeleteConfirm() {
  const [target, setTarget] = useState<{ label: string; impact: DeleteImpact | null; run: () => Promise<void> } | null>(
    null
  )
  return { target, ask: setTarget, close: () => setTarget(null) }
}

// ---------------------------------------------------------------------------
// Elenco corsi
// ---------------------------------------------------------------------------

export function CoursesPage() {
  const nav = useNav()
  const toast = useToast()
  const courses = useLoad(() => call('listCourses'), [])
  const [editing, setEditing] = useState<Editing<Course>>(null)

  return (
    <>
      <PageHeader
        title="Corsi"
        icon="course"
        help="primi-passi"
        subtitle="Organizza i tuoi corsi di studio, le materie e i panieri di domande."
        actions={
          <button className="btn btn-primary" onClick={() => setEditing({ mode: 'new' })}><Icon name="plus" />
            Nuovo corso
          </button>
        }
      />
      <LoadState state={courses}>
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="Nessun corso"
              text="Inizia creando il tuo corso di laurea o percorso di studio. Poi potrai aggiungere materie e panieri."
              action={
                <button className="btn btn-primary" onClick={() => setEditing({ mode: 'new' })}><Icon name="plus" />
                  Crea il primo corso
                </button>
              }
            />
          ) : (
            <ul className="card-list">
              {list.map((c) => (
                <li key={c.id}>
                  <button className="card card-button" onClick={() => nav({ page: 'course', id: c.id })}>
<span className="card-head">
                    <IconBadge name="course" tone="accent" />
                    <span>
                      <span className="card-title">{c.name}</span>
                      {c.description && <span className="cell-sub">{c.description}</span>}
                    </span>
                  </span>
                  </button>
                </li>
              ))}
            </ul>
          )
        }
      </LoadState>
      <NameDescriptionModal
        open={editing !== null}
        title="Nuovo corso"
        nameLabel="Nome del corso"
        onClose={() => setEditing(null)}
        onSave={async (v) => {
          const created = await call('createCourse', v)
          setEditing(null)
          toast('Corso creato')
          nav({ page: 'course', id: created.id })
        }}
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Dettaglio corso: materie
// ---------------------------------------------------------------------------

export function CoursePage({ id }: { id: string }) {
  const nav = useNav()
  const toast = useToast()
  const course = useLoad(() => call('getCourse', id), [id])
  const subjects = useLoad(() => call('listSubjects', id), [id])
  const panieri = useLoad(async () => ({ list: await call('listCoursePanieri', id), progress: await call('quizProgress') }), [id])
  const [editCourse, setEditCourse] = useState(false)
  const [newSubject, setNewSubject] = useState(false)
  const [newPaniere, setNewPaniere] = useState(false)
  const del = useDeleteConfirm()

  return (
    <LoadState state={course}>
      {(c) => (
        <>
          <PageHeader
            crumbs={[{ label: 'Corsi', onClick: () => nav({ page: 'courses' }) }]}
            title={c.name}
            icon="course"
            subtitle={c.description || undefined}
            actions={
              <>
                <button className="btn" onClick={() => setEditCourse(true)}><Icon name="edit" />
                  Modifica
                </button>
                <button
                  className="btn btn-danger-ghost"
                  onClick={async () =>
                    del.ask({
                      label: `il corso “${c.name}”`,
                      impact: await call('courseDeleteImpact', c.id),
                      run: async () => {
                        await call('deleteCourse', c.id)
                        toast('Corso eliminato')
                        nav({ page: 'courses' })
                      }
                    })
                  }
                ><Icon name="trash" />
                  Elimina
                </button>
              </>
            }
          />
          <Section
            title="Materie"
            icon="book"
            actions={
              <button className="btn btn-primary" onClick={() => setNewSubject(true)}><Icon name="plus" />
                Nuova materia
              </button>
            }
          >
            <LoadState state={subjects}>
              {(list) =>
                list.length === 0 ? (
                  <EmptyState
                    title="Nessuna materia"
                    text="Aggiungi le materie (insegnamenti) di questo corso."
                    action={
                      <button className="btn btn-primary" onClick={() => setNewSubject(true)}><Icon name="plus" />
                        Aggiungi una materia
                      </button>
                    }
                  />
                ) : (
                  <ul className="card-list">
                    {list.map((s) => (
                      <li key={s.id}>
                        <button className="card card-button" onClick={() => nav({ page: 'subject', id: s.id })}>
<span className="card-head">
                    <IconBadge name="book" tone="teal" />
                    <span>
                      <span className="card-title">{s.name}</span>
                      {s.description && <span className="cell-sub">{s.description}</span>}
                    </span>
                  </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              }
            </LoadState>
          </Section>

          <Section
            title="Panieri"
            icon="layers"
            actions={
              <>
                <button className="btn" onClick={() => nav({ page: 'import' })}>
                  <Icon name="upload" />
                  Importa
                </button>
                <button className="btn btn-primary" onClick={() => setNewPaniere(true)}>
                  <Icon name="plus" />
                  Nuovo paniere
                </button>
              </>
            }
          >
            <LoadState state={panieri}>
              {({ list, progress }) =>
                list.length === 0 ? (
                  <EmptyState
                    title="Nessun paniere"
                    text="Crea un paniere o importa un file di domande: puoi collegarlo a una materia oppure lasciarlo nel corso."
                    action={
                      <button className="btn btn-primary" onClick={() => setNewPaniere(true)}>
                        <Icon name="plus" />
                        Nuovo paniere
                      </button>
                    }
                  />
                ) : (
                  <PaniereGrid panieri={list} progress={progress} showWhere />
                )
              }
            </LoadState>
          </Section>
          {newPaniere && (
            <PaniereModal
              open
              initialCourse={c.id}
              onClose={() => setNewPaniere(false)}
              onSaved={(p) => {
                toast('Paniere creato')
                nav({ page: 'paniere', id: p.id })
              }}
            />
          )}

          <NameDescriptionModal
            open={editCourse}
            title="Modifica corso"
            nameLabel="Nome del corso"
            initial={c}
            onClose={() => setEditCourse(false)}
            onSave={async (v) => {
              await call('updateCourse', c.id, v)
              setEditCourse(false)
              toast('Corso aggiornato')
              course.reload()
            }}
          />
          <NameDescriptionModal
            open={newSubject}
            title="Nuova materia"
            nameLabel="Nome della materia"
            onClose={() => setNewSubject(false)}
            onSave={async (v) => {
              await call('createSubject', { ...v, courseId: c.id })
              setNewSubject(false)
              toast('Materia creata')
              subjects.reload()
            }}
          />
          <DeleteDialog del={del} />
        </>
      )}
    </LoadState>
  )
}

function DeleteDialog({ del }: { del: ReturnType<typeof useDeleteConfirm> }) {
  return (
    <ConfirmDialog
      open={del.target !== null}
      title="Confermi l’eliminazione?"
      danger
      confirmLabel="Elimina definitivamente"
      message={
        del.target && (
          <>
            <p>Stai per eliminare {del.target.label}.</p>
            <p>{impactText(del.target.impact)}</p>
            <p className="muted">L’operazione non si può annullare. Se hai dubbi, crea prima una copia di sicurezza dalle Impostazioni.</p>
          </>
        )
      }
      onCancel={del.close}
      onConfirm={async () => {
        await del.target?.run()
        del.close()
      }}
    />
  )
}

// ---------------------------------------------------------------------------
// Dettaglio materia: panieri ed esami
// ---------------------------------------------------------------------------

export function SubjectPage({ id }: { id: string }) {
  const nav = useNav()
  const toast = useToast()
  const subject = useLoad(async () => {
    const s = await call('getSubject', id)
    const course = await call('getCourse', s.courseId)
    return { subject: s, course }
  }, [id])
  const panieri = useLoad(() => call('listPanieri', id), [id])
  const exams = useLoad(() => call('listExams', id), [id])
  const [editSubject, setEditSubject] = useState(false)
  const [newPaniere, setNewPaniere] = useState(false)
  const [editingExam, setEditingExam] = useState<Editing<Exam>>(null)
  const del = useDeleteConfirm()

  return (
    <LoadState state={subject}>
      {({ subject: s, course: c }: { subject: Subject; course: Course }) => (
        <>
          <PageHeader
            icon="book"
            tone="teal"
            crumbs={[
              { label: 'Corsi', onClick: () => nav({ page: 'courses' }) },
              { label: c.name, onClick: () => nav({ page: 'course', id: c.id }) }
            ]}
            title={s.name}
            subtitle={s.description || undefined}
            actions={
              <>
                <button className="btn" onClick={() => setEditSubject(true)}><Icon name="edit" />
                  Modifica
                </button>
                <button
                  className="btn btn-danger-ghost"
                  onClick={async () =>
                    del.ask({
                      label: `la materia “${s.name}”`,
                      impact: await call('subjectDeleteImpact', s.id),
                      run: async () => {
                        await call('deleteSubject', s.id)
                        toast('Materia eliminata')
                        nav({ page: 'course', id: c.id })
                      }
                    })
                  }
                ><Icon name="trash" />
                  Elimina
                </button>
              </>
            }
          />

          <LessonsSection subjectId={s.id} />

          <LoadState state={panieri}>
            {(list) => (
              <div className="panel linkbox">
                <IconBadge name="layers" tone="violet" />
                <div>
                  <strong>Panieri di questa materia</strong>
                  <p className="muted small">
                    {list.length === 0
                      ? 'Nessun paniere ancora. I panieri hanno una sezione dedicata.'
                      : `${plural(list.length, 'paniere', 'panieri')} con ${plural(
                          list.reduce((n, p) => n + p.questionCount, 0),
                          'domanda',
                          'domande'
                        )}: li trovi nella pagina del corso e nella sezione Panieri.`}
                  </p>
                </div>
                <div className="actions">
                  <button className="btn" onClick={() => nav({ page: 'course', id: c.id })}>
                    <Icon name="layers" />
                    Vai ai panieri del corso
                  </button>
                  <button className="btn btn-primary" onClick={() => setNewPaniere(true)}>
                    <Icon name="plus" />
                    Nuovo paniere
                  </button>
                </div>
              </div>
            )}
          </LoadState>


          <LoadState state={exams}>
            {(list) => {
              const today = new Date().toISOString().slice(0, 10)
              const next = list.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))[0]
              return (
                <div className="panel linkbox">
                  <IconBadge name="exam" tone="warn" />
                  <div>
                    <strong>Esami di questa materia</strong>
                    <p className="muted small">
                      {list.length === 0
                        ? 'Nessun esame. Gli esami hanno una sezione dedicata e compaiono nel calendario.'
                        : `${plural(list.length, 'esame', 'esami')}${next ? `, il prossimo il ${formatDate(next.date)}` : ''}: li gestisci nella sezione Esami.`}
                    </p>
                  </div>
                  <div className="actions">
                    <button className="btn" onClick={() => nav({ page: 'exams' })}>
                      <Icon name="exam" />
                      Vai agli esami
                    </button>
                    <button className="btn btn-primary" onClick={() => setEditingExam({ mode: 'new' })}>
                      <Icon name="plus" />
                      Nuovo esame
                    </button>
                  </div>
                </div>
              )
            }}
          </LoadState>

          <NameDescriptionModal
            open={editSubject}
            title="Modifica materia"
            nameLabel="Nome della materia"
            initial={s}
            onClose={() => setEditSubject(false)}
            onSave={async (v) => {
              await call('updateSubject', s.id, { ...v, courseId: s.courseId })
              setEditSubject(false)
              toast('Materia aggiornata')
              subject.reload()
            }}
          />
          {newPaniere && (
            <PaniereModal
              open
              initialCourse={c.id}
              initialSubject={s.id}
              onClose={() => setNewPaniere(false)}
              onSaved={(p) => {
                toast('Paniere creato')
                nav({ page: 'paniere', id: p.id })
              }}
            />
          )}
          <ExamModal
            open={editingExam !== null}
            initial={editingExam?.mode === 'edit' ? editingExam.item : undefined}
            onClose={() => setEditingExam(null)}
            onSave={async (v) => {
              if (editingExam?.mode === 'edit') {
                await call('updateExam', editingExam.item.id, { ...v, subjectId: s.id })
                toast('Esame aggiornato')
              } else {
                await call('createExam', { ...v, subjectId: s.id })
                toast('Esame aggiunto')
              }
              setEditingExam(null)
              exams.reload()
            }}
          />
          <DeleteDialog del={del} />
        </>
      )}
    </LoadState>
  )
}

// ---------------------------------------------------------------------------
// Dettaglio paniere: domande
// ---------------------------------------------------------------------------

/**
 * Toglie le risposte messe dalla regola "la risposta A è sempre esatta" quando non andava applicata.
 * Compare solo se nel paniere ci sono domande con una risposta presa da quella regola.
 */
function RuleAnswersButton({ paniereId, onDone }: { paniereId: string; onDone: () => void }) {
  const toast = useToast()
  const info = useLoad(() => call('paniereRuleAnswers', paniereId, false), [paniereId])
  const [open, setOpen] = useState(false)
  const n = info.data?.count ?? 0
  if (!n) return null
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)} title="Togli le risposte assegnate dalla regola del file «la risposta A è sempre esatta»">
        <Icon name="reset" />
        Togli risposte della regola ({n})
      </button>
      <ConfirmDialog
        open={open}
        title="Togliere le risposte della regola?"
        message={
          <p>
            {n === 1 ? '1 domanda ha' : `${n} domande hanno`} la risposta presa dalla regola del file («la risposta indicata è sempre quella
            esatta»), non da un’indicazione sulla domanda. Le risposte verranno tolte e le domande torneranno «senza risposta», da completare
            in Revisione o con un file delle soluzioni. Le risposte che hai cambiato a mano restano come sono.
          </p>
        }
        confirmLabel="Togli le risposte"
        danger
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          const r = await call('paniereRuleAnswers', paniereId, true)
          setOpen(false)
          toast(`Risposte tolte da ${r.removed === 1 ? '1 domanda' : `${r.removed} domande`}`, 'success')
          info.reload()
          onDone()
        }}
      />
    </>
  )
}

/**
 * "Trova le risposte con l'AI": per le domande senza risposta cerca sul web (servizi di Ricerca fonti) e chiede
 * all'AI la risposta esatta. Parte solo dopo la conferma, con avanzamento, annullamento ed elenco finale.
 */
function AiAnswersButton({ paniereId, onDone }: { paniereId: string; onDone: () => void }) {
  const nav = useNav()
  const info = useLoad(() => call('aiAnswersInfo', paniereId), [paniereId])
  const [ask, setAsk] = useState(false)
  const [job, setJob] = useState<AiAnswersStatus | null>(null)
  const [show, setShow] = useState(false)
  // Se una ricerca per questo paniere è già in corso (es. dopo aver cambiato pagina), la si mostra.
  useEffect(() => {
    void call('aiAnswersStatus').then((st) => {
      if (st.paniereId === paniereId && (st.running || st.results.length)) setJob(st)
    })
  }, [paniereId])
  useEffect(() => {
    if (!job?.running) return
    const t = setInterval(() => {
      void call('aiAnswersStatus').then((st) => {
        setJob(st)
        if (!st.running) {
          info.reload()
          onDone()
        }
      })
    }, 1000)
    return () => clearInterval(t)
  }, [job?.running])
  const d = info.data
  const running = job?.running && job.paniereId === paniereId
  if (!d || (!d.missing && !running && !job?.results.length)) return null
  return (
    <>
      <button className="btn" onClick={() => (running || job ? setShow(true) : setAsk(true))} title="Cerca sul web la risposta esatta delle domande senza risposta">
        <Icon name={running ? 'loading' : 'ai'} className={running ? 'spin' : undefined} />
        {running ? `Risposte con l’AI: ${job!.done} di ${job!.total}` : job?.results.length && !d.missing ? 'Risposte trovate dall’AI' : `Trova le risposte con l’AI (${d.missing})`}
      </button>
      <ConfirmDialog
        open={ask}
        title="Trovare le risposte con l’AI?"
        message={
          <>
            <p>
              {plural(d.missing, 'domanda è', 'domande sono')} senza risposta. Per {d.perRun === 1 ? 'questa domanda' : `le prime ${d.perRun}`}{' '}
              QUESITA cerca il testo sul web e chiede all’AI di scegliere la risposta esatta in base ai risultati.
            </p>
            <ul className="small">
              <li>
                Ricerca: {d.search.length ? d.search.join(' e ') : <strong>nessun servizio attivo</strong>} ({d.searchesLeft} ricerche ancora disponibili oggi;
                ne serve una per domanda).
              </li>
              <li>
                AI: {d.ai ? (d.ai.scope === 'cloud' ? `${d.ai.reason} (cloud: il testo delle domande e i risultati vengono inviati al servizio)` : 'AI locale, i dati restano sul computer') : <strong>nessuna AI disponibile</strong>}
                {d.cost !== null && ` · costo stimato circa ${d.cost.toFixed(2)} $`}.
              </li>
              <li>Le risposte trovate sono segnate come «trovate dall’AI, da controllare», con la fiducia e le fonti reali della ricerca. Quelle incerte restano senza risposta.</li>
            </ul>
            {!d.search.length && (
              <p>
                Attiva prima un servizio in <a href="#" onClick={(e) => { e.preventDefault(); setAsk(false); nav({ page: 'settings' }) }}>Impostazioni › Ricerca fonti</a>: Wikipedia è gratuito e senza chiave.
              </p>
            )}
          </>
        }
        confirmLabel="Cerca le risposte"
        onCancel={() => setAsk(false)}
        onConfirm={async () => {
          const st = await call('aiAnswersStart', paniereId)
          setJob(st)
          setAsk(false)
          setShow(true)
        }}
      />
      <Modal title="Risposte trovate dall’AI" open={show} onClose={() => setShow(false)} wide>
        {job && (
          <div className="modal-body">
            <p>
              {job.running ? (
                <>
                  <Icon name="loading" className="spin" /> Domanda {Math.min(job.done + 1, job.total)} di {job.total}…{' '}
                </>
              ) : job.cancelled ? (
                'Ricerca annullata. '
              ) : (
                'Ricerca finita. '
              )}
              {plural(job.found, 'risposta trovata', 'risposte trovate')}, {plural(job.skipped, 'domanda', 'domande')} senza una risposta sicura
              {job.provider && ` · ${job.provider}`}.
            </p>
            {job.message && <p className="error-text">{job.message}</p>}
            {job.results.length > 0 && (
              <ul className="ai-answers">
                {job.results.map((r) => (
                  <li key={r.questionId}>
                    <a href="#" onClick={(e) => { e.preventDefault(); setShow(false); nav({ page: 'question', id: r.questionId }) }}>{r.text}</a>
                    <div>
                      <strong>{r.answer}</strong> <span className="muted small">fiducia {Math.round(r.confidence * 100)}%</span>
                    </div>
                    <div className="muted small">
                      {r.sources.length
                        ? r.sources.map((s, i) => (
                            <span key={s.url}>
                              {i > 0 && ' · '}
                              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
                            </span>
                          ))
                        : 'Nessuna fonte della ricerca la conferma: si basa sulle conoscenze del modello.'}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="modal-actions">
          {job?.running && (
            <button className="btn btn-danger" onClick={() => void call('aiAnswersCancel')}><Icon name="stop" />
              Ferma
            </button>
          )}
          {!job?.running && d.missing > 0 && (
            <button className="btn" onClick={() => { setShow(false); setAsk(true) }}><Icon name="ai" />
              Cerca le altre ({d.missing})
            </button>
          )}
          <button className="btn btn-primary" onClick={() => setShow(false)}><Icon name="close" />
            Chiudi
          </button>
        </div>
      </Modal>
    </>
  )
}

export function PanierePage({ id }: { id: string }) {
  const nav = useNav()
  const toast = useToast()
  const ctx = useLoad(async () => {
    const paniere = await call('getPaniere', id)
    return { paniere, ...(await loadPaniereContext(paniere)) }
  }, [id])
  const [search, setSearch] = useState('')
  const questions = useLoad(() => call('listQuestions', { paniereId: id, search, limit: 1000 }), [id, search])
  const [editPaniere, setEditPaniere] = useState(false)
  const del = useDeleteConfirm()

  return (
    <LoadState state={ctx}>
      {({ paniere: p, subject: s, course: c }) => (
        <>
          <PageHeader
            icon="layers"
            tone="violet"
            crumbs={paniereCrumbs(nav, { course: c, subject: s }, false)}
            title={p.name}
            subtitle={p.description || (!c && !s ? 'Paniere libero: non è collegato a un corso o a una materia.' : undefined)}
            actions={
              <>
                <button className="btn btn-primary" onClick={() => nav({ page: 'new-question', paniereId: p.id })}><Icon name="plus" />
                  Nuova domanda
                </button>
                <button className="btn" onClick={() => nav({ page: 'import', paniereId: p.id })}><Icon name="fileUp" />
                  Importa da file
                </button>
                <button className="btn" onClick={() => nav({ page: 'review', tab: 'missing', paniereId: p.id })} title="Completa le risposte mancanti e rivedi le domande segnalate">
                  <Icon name="review" />
                  Revisione
                </button>
<RuleAnswersButton paniereId={p.id} onDone={() => questions.reload()} />
                <AiAnswersButton paniereId={p.id} onDone={() => questions.reload()} />
<ExportMenu paniereId={p.id} />
                <button className="btn" onClick={() => setEditPaniere(true)}><Icon name="edit" />
                  Modifica
                </button>
                <button
                  className="btn btn-danger-ghost"
                  onClick={async () =>
                    del.ask({
                      label: `il paniere “${p.name}”`,
                      impact: await call('paniereDeleteImpact', p.id),
                      run: async () => {
                        await call('deletePaniere', p.id)
                        toast('Paniere eliminato')
                        nav(s ? { page: 'subject', id: s.id } : c ? { page: 'course', id: c.id } : { page: 'panieri' })
                      }
                    })
                  }
                ><Icon name="trash" />
                  Elimina
                </button>
              </>
            }
          />
          <div className="toolbar">
            <label className="sr-only" htmlFor="paniere-search">
              Cerca nel paniere
            </label>
            <input
              id="paniere-search"
              type="search"
              placeholder="Cerca nel testo di domande, opzioni e risposte…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <LoadState state={questions}>
            {(list) =>
              list.length === 0 ? (
                search ? (
                  <p className="muted">Nessuna domanda corrisponde alla ricerca.</p>
                ) : (
                  <EmptyState
                    title="Il paniere è vuoto"
                    text="Inserisci le domande a mano oppure importale da un file CSV o PDF."
                    action={
                      <div className="actions">
                        <button className="btn btn-primary" onClick={() => nav({ page: 'new-question', paniereId: p.id })}><Icon name="plus" />
                          Aggiungi la prima domanda
                        </button>
                        <button className="btn" onClick={() => nav({ page: 'import', paniereId: p.id })}><Icon name="fileUp" />
                          Importa da file
                        </button>
                      </div>
                    }
                  />
                )
              ) : (
                <QuestionTable items={list} showPath={false} />
              )
            }
          </LoadState>
          {editPaniere && (
            <PaniereModal
              open
              paniere={p}
              onClose={() => setEditPaniere(false)}
              onSaved={() => {
                setEditPaniere(false)
                toast('Paniere aggiornato')
                ctx.reload()
              }}
            />
          )}
          <DeleteDialog del={del} />
        </>
      )}
    </LoadState>
  )
}
