import { call } from '../api'
import { Icon, IconBadge, type IconName, type Tone } from '../components/icons'
import { EmptyState, LoadState, PageHeader, Section, formatDate, plural, useLoad } from '../components/ui'
import { useNav } from '../nav'

function greeting(d = new Date()): string {
  const h = d.getHours()
  return h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera'
}

/** Giorni di calendario da oggi alla data (AAAA-MM-GG). */
function daysUntil(iso: string): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`)
  return Math.round((d.getTime() - today.getTime()) / 86_400_000)
}

function whenText(days: number): string {
  if (days === 0) return 'oggi'
  if (days === 1) return 'domani'
  return `tra ${days} giorni`
}

function SubjectsOverview() {
  const nav = useNav()
  const subjects = useLoad(() => call('dashboardSubjects'), [])
  return (
    <Section title="Le tue materie" icon="book">
      <LoadState state={subjects}>
        {(list) =>
          list.length === 0 ? (
            <p className="muted">Nessuna materia ancora. Aggiungine una dalla pagina di un corso.</p>
          ) : (
            <ul className="subject-grid">
              {list.map((s) => {
                const days = s.nextExam ? daysUntil(s.nextExam.date) : null
                return (
                  <li key={s.id} className="card subject-card">
                    <button className="subject-card-head" onClick={() => nav({ page: 'subject', id: s.id })}>
                      <IconBadge name="book" tone="teal" />
                      <span>
                        <span className="card-title">{s.name}</span>
                        <span className="cell-sub">{s.courseName}</span>
                      </span>
                      {s.nextExam && days !== null && (
                        <span className={`tag ${days <= 7 ? 'tag-warn' : 'tag-neutral'}`} title={`${s.nextExam.name} · ${formatDate(s.nextExam.date)}`}>
                          <Icon name="calendar" size={13} />
                          Esame {whenText(days)}
                        </span>
                      )}
                    </button>
                    <div className="subject-cols">
                      <div>
                        <p className="subject-col-title">
                          <Icon name="layers" size={14} /> Panieri
                        </p>
                        {s.panieri.length === 0 ? (
                          <p className="muted small">Nessun paniere.</p>
                        ) : (
                          <ul className="subject-links">
                            {s.panieri.map((p) => (
                              <li key={p.id}>
                                <button className="link" onClick={() => nav({ page: 'paniere', id: p.id })}>
                                  {p.name}
                                </button>
                                <span className="muted small">{plural(p.questionCount, 'domanda', 'domande')}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <p className="subject-col-title">
                          <Icon name="lesson" size={14} /> Lezioni
                        </p>
                        {s.lessons.length === 0 ? (
                          <p className="muted small">Nessuna lezione.</p>
                        ) : (
                          <ul className="subject-links">
                            {s.lessons.slice(0, 6).map((l) => (
                              <li key={l.id}>
                                <button className="link" onClick={() => nav({ page: 'subject', id: s.id })}>
                                  {l.title}
                                </button>
                                <span className="muted small">{plural(l.fileCount, 'file', 'file')}</span>
                              </li>
                            ))}
                            {s.lessons.length > 6 && (
                              <li>
                                <button className="link small" onClick={() => nav({ page: 'subject', id: s.id })}>
                                  Altre {s.lessons.length - 6} lezioni <Icon name="next" size={13} />
                                </button>
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )
        }
      </LoadState>
    </Section>
  )
}

export function DashboardPage() {
  const nav = useNav()
  const summary = useLoad(() => call('dashboard'), [])
  const study = useLoad(() => call('quizProgress'), [])

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Preparati. Esercitati. Supera." icon="dashboard" help="primi-passi" />
      <LoadState state={summary}>
        {(s) =>
          s.counts.courses === 0 ? (
            <>
              <section className="hero" aria-label="Benvenuto">
                <div>
                  <h2>Benvenuto in QUESITA</h2>
                  <p>
                    Organizza i panieri, importa le domande, controlla le risposte ed esercitati con quiz e simulazioni. Tutti i dati
                    restano su questo computer.
                  </p>
                </div>
                <div className="actions">
                  <button className="btn btn-primary" onClick={() => nav({ page: 'courses' })}>
                    <Icon name="plus" />
                    Crea il primo corso
                  </button>
                  <button className="btn" onClick={() => nav({ page: 'guide' })}>
                    <Icon name="help" />
                    Leggi la guida
                  </button>
                </div>
              </section>
              <EmptyState
                icon="rocket"
                title="Inizia in tre passi"
                text="1. Crea un corso e una materia. 2. Aggiungi un paniere e le domande, a mano o da file. 3. Esercitati con i quiz."
              />
            </>
          ) : (
            <>
              <LoadState state={study}>
                {(q) => (
                  <section className="hero" aria-label="Riepilogo dello studio">
                    <div>
                      <h2>{greeting()}!</h2>
                      <p>
                        {q.eligible === 0
                          ? 'Aggiungi le risposte alle domande per poterti esercitare con i quiz.'
                          : q.sessions === 0
                            ? `Hai ${plural(q.eligible, 'domanda pronta', 'domande pronte')} per i quiz. È il momento di iniziare.`
                            : `Hai affrontato ${q.seen} domande su ${q.eligible}: ${q.lastCorrect} giuste e ${q.lastWrong} da ripassare.`}
                      </p>
                    </div>
                    <div className="actions">
                      {q.eligible > 0 && (
                        <button className="btn btn-primary" onClick={() => nav({ page: 'quiz' })}>
                          <Icon name={q.lastWrong > 0 ? 'repeat' : 'play'} />
                          {q.lastWrong > 0 ? `Ripassa le sbagliate (${q.lastWrong})` : 'Fai un quiz'}
                        </button>
                      )}
                      <button className="btn" onClick={() => nav({ page: 'import' })}>
                        <Icon name="upload" />
                        Importa
                      </button>
                    </div>
                  </section>
                )}
              </LoadState>

              <dl className="stats" aria-label="Riepilogo dei dati salvati">
                {(
                  [
                    ['Corsi', s.counts.courses, 'course', 'accent'],
                    ['Materie', s.counts.subjects, 'book', 'teal'],
                    ['Panieri', s.counts.panieri, 'layers', 'violet'],
                    ['Domande', s.counts.questions, 'question', 'accent'],
                    ['Esami', s.counts.exams, 'calendar', 'warn']
                  ] as Array<[string, number, IconName, Tone]>
                ).map(([label, value, icon, tone]) => (
                  <div key={label} className="stat">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                    <IconBadge name={icon} tone={tone} />
                  </div>
                ))}
              </dl>

              <LoadState state={study}>
                {(q) => {
                  const steps = [
                    { done: s.counts.courses > 0, title: 'Crea un corso', text: 'Con una materia e un paniere.', route: { page: 'courses' as const } },
                    { done: s.counts.questions > 0, title: 'Aggiungi domande', text: 'A mano o importandole da CSV o PDF.', route: { page: 'import' as const } },
                    { done: q.sessions > 0, title: 'Fai il primo quiz', text: 'Anche solo 5 domande.', route: { page: 'quiz' as const } }
                  ]
                  if (steps.every((x) => x.done)) return null
                  return (
                    <Section title="Primi passi" icon="rocket">
                      <ol className="steps">
                        {steps.map((st) => (
                          <li key={st.title} className={`step${st.done ? ' step-done' : ''}`}>
                            <IconBadge name={st.done ? 'ok' : 'pending'} tone={st.done ? 'success' : 'muted'} size={18} />
                            <div>
                              <strong>{st.title}</strong>
                              <p>{st.done ? 'Fatto.' : st.text}</p>
                              {!st.done && (
                                <button className="link small" onClick={() => nav(st.route)}>
                                  Vai <Icon name="next" size={14} />
                                </button>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    </Section>
                  )
                }}
              </LoadState>

              <SubjectsOverview />

              <Section title="Prossimi esami" icon="calendar">
                {s.upcomingExams.length === 0 ? (
                  <p className="muted">Nessun esame in programma. Puoi aggiungerli dalla pagina di una materia.</p>
                ) : (
                  <ul className="card-list">
                    {s.upcomingExams.map((e) => {
                      const days = e.date ? daysUntil(e.date) : null
                      return (
                        <li key={e.id}>
                          <button className="card card-button" onClick={() => nav({ page: 'subject', id: e.subjectId })}>
                            <span className="card-head">
                              <IconBadge name="calendar" tone={days !== null && days <= 7 ? 'warn' : 'teal'} />
                              <span>
                                <span className="card-title">{e.name}</span>
                                <span className="cell-sub">{e.subjectName}</span>
                              </span>
                            </span>
                            <span className="card-meta">
                              <span>{formatDate(e.date)}</span>
                              {days !== null && <span className={days <= 7 ? 'tag tag-warn' : 'tag tag-neutral'}>{whenText(days)}</span>}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Section>
            </>
          )
        }
      </LoadState>
    </>
  )
}
