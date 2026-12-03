/**
 * Pagine di organizzazione: corsi, materie (con esami e panieri) e panieri.
 */
import { useState } from 'react'
import type { Course, DeleteImpact, Exam, Paniere, Subject } from '../../../core/model'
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
import { Icon, IconBadge } from '../components/icons'
import { LessonsSection } from './lessons'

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
  const [editCourse, setEditCourse] = useState(false)
  const [newSubject, setNewSubject] = useState(false)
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

          <Section
            title="Panieri"
            icon="layers"
            actions={
              <button className="btn btn-primary" onClick={() => setNewPaniere(true)}><Icon name="plus" />
                Nuovo paniere
              </button>
            }
          >
            <LoadState state={panieri}>
              {(list) =>
                list.length === 0 ? (
                  <EmptyState
                    title="Nessun paniere"
                    text="Un paniere raccoglie le domande di una materia. Creane uno per iniziare a inserire domande."
                    action={
                      <button className="btn btn-primary" onClick={() => setNewPaniere(true)}><Icon name="plus" />
                        Crea un paniere
                      </button>
                    }
                  />
                ) : (
                  <ul className="card-list">
                    {list.map((p) => (
                      <li key={p.id}>
                        <button className="card card-button" onClick={() => nav({ page: 'paniere', id: p.id })}>
<span className="card-head">
                    <IconBadge name="layers" tone="violet" />
                    <span>
                      <span className="card-title">{p.name}</span>
                      <span className="cell-sub">{plural(p.questionCount, 'domanda', 'domande')}</span>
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

          <LessonsSection subjectId={s.id} />

          <Section
            title="Esami e appelli"
            icon="calendar"
            actions={
              <button className="btn" onClick={() => setEditingExam({ mode: 'new' })}><Icon name="plus" />
                Aggiungi esame
              </button>
            }
          >
            <LoadState state={exams}>
              {(list) =>
                list.length === 0 ? (
                  <p className="muted">Nessun esame registrato per questa materia.</p>
                ) : (
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Esame</th>
                        <th scope="col">Data</th>
                        <th scope="col">Note</th>
                        <th scope="col">
                          <span className="sr-only">Azioni</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((e) => (
                        <tr key={e.id}>
                          <td>{e.name}</td>
                          <td>{formatDate(e.date)}</td>
                          <td className="muted">{e.notes}</td>
                          <td className="row-actions">
                            <button className="btn btn-small" onClick={() => setEditingExam({ mode: 'edit', item: e })}><Icon name="edit" />
                              Modifica
                            </button>
                            <button
                              className="btn btn-small btn-danger-ghost"
                              onClick={() =>
                                del.ask({
                                  label: `l’esame “${e.name}”`,
                                  impact: null,
                                  run: async () => {
                                    await call('deleteExam', e.id)
                                    toast('Esame eliminato')
                                    exams.reload()
                                  }
                                })
                              }
                            ><Icon name="trash" />
                              Elimina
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
          <NameDescriptionModal
            open={newPaniere}
            title="Nuovo paniere"
            nameLabel="Nome del paniere"
            onClose={() => setNewPaniere(false)}
            onSave={async (v) => {
              const p = await call('createPaniere', { ...v, subjectId: s.id })
              setNewPaniere(false)
              toast('Paniere creato')
              nav({ page: 'paniere', id: p.id })
            }}
          />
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

export function PanierePage({ id }: { id: string }) {
  const nav = useNav()
  const toast = useToast()
  const ctx = useLoad(async () => {
    const paniere = await call('getPaniere', id)
    const subject = await call('getSubject', paniere.subjectId)
    const course = await call('getCourse', subject.courseId)
    return { paniere, subject, course }
  }, [id])
  const [search, setSearch] = useState('')
  const questions = useLoad(() => call('listQuestions', { paniereId: id, search, limit: 1000 }), [id, search])
  const [editPaniere, setEditPaniere] = useState(false)
  const del = useDeleteConfirm()

  return (
    <LoadState state={ctx}>
      {({ paniere: p, subject: s, course: c }: { paniere: Paniere; subject: Subject; course: Course }) => (
        <>
          <PageHeader
            icon="layers"
            tone="violet"
            crumbs={[
              { label: 'Corsi', onClick: () => nav({ page: 'courses' }) },
              { label: c.name, onClick: () => nav({ page: 'course', id: c.id }) },
              { label: s.name, onClick: () => nav({ page: 'subject', id: s.id }) }
            ]}
            title={p.name}
            subtitle={p.description || undefined}
            actions={
              <>
                <button className="btn btn-primary" onClick={() => nav({ page: 'new-question', paniereId: p.id })}><Icon name="plus" />
                  Nuova domanda
                </button>
                <button className="btn" onClick={() => nav({ page: 'import', paniereId: p.id })}><Icon name="fileUp" />
                  Importa da file
                </button>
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
                        nav({ page: 'subject', id: s.id })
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
          <NameDescriptionModal
            open={editPaniere}
            title="Modifica paniere"
            nameLabel="Nome del paniere"
            initial={p}
            onClose={() => setEditPaniere(false)}
            onSave={async (v) => {
              await call('updatePaniere', p.id, { ...v, subjectId: p.subjectId })
              setEditPaniere(false)
              toast('Paniere aggiornato')
              ctx.reload()
            }}
          />
          <DeleteDialog del={del} />
        </>
      )}
    </LoadState>
  )
}
