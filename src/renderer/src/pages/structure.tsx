/**
 * Pagine di organizzazione: corsi, materie (con esami e panieri) e panieri.
 */
import { useState } from 'react'
import type { Course, DeleteImpact, Exam, Subject } from '../../../core/model'
import { call } from '../api'
import { ExamModal, NameDescriptionModal, impactText } from '../components/forms'
import {
  ConfirmDialog,
  EmptyState,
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
