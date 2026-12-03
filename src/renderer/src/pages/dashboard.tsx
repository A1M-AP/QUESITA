import { call, errorMessage } from '../api'
import { Icon, IconBadge, type IconName, type Tone } from '../components/icons'
import { EmptyState, LoadState, PageHeader, Section, formatDate, plural, useLoad, useToast } from '../components/ui'
import { useNav, type Route } from '../nav'
import { countdownText, daysFromToday, isoDay, subjectColor } from './exams'
import { ProgressBar } from './panieri'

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
    <Section
      title="Le tue materie"
      icon="book"
      actions={
        <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'courses' })}>
          Corsi e materie <Icon name="next" size={14} />
        </button>
      }
    >
      <LoadState state={subjects}>
        {(list) =>
          list.length === 0 ? (
            <p className="muted">Nessuna materia ancora. Aggiungine una dalla pagina di un corso.</p>
          ) : (
            <ul className="subject-grid">
              {list.map((s) => {
                const days = s.nextExam ? daysUntil(s.nextExam.date) : null
                const questions = s.panieri.reduce((n, p) => n + p.questionCount, 0)
                return (
                  <li key={s.id} className="card subject-card">
                    <button className="subject-card-head" onClick={() => nav({ page: 'subject', id: s.id })} title={`${s.name} · ${s.courseName}`}>
                      <IconBadge name="book" tone="teal" />
                      <span className="min0">
                        <span className="card-title clamp-2">{s.name}</span>
                        <span className="cell-sub truncate">{s.courseName}</span>
                      </span>
                    </button>
                    <div className="subject-meta">
                      <span className="tag tag-neutral">
                        <Icon name="layers" size={13} />
                        {plural(s.panieri.length, 'paniere', 'panieri')}
                      </span>
                      <span className="tag tag-neutral">
                        <Icon name="question" size={13} />
                        {plural(questions, 'domanda', 'domande')}
                      </span>
                      <span className="tag tag-neutral">
                        <Icon name="lesson" size={13} />
                        {plural(s.lessons.length, 'lezione', 'lezioni')}
                      </span>
                      {s.nextExam && days !== null && (
                        <span className={`tag ${days <= 7 ? 'tag-warn' : 'tag-neutral'}`} title={`${s.nextExam.name} · ${formatDate(s.nextExam.date)}`}>
                          <Icon name="calendar" size={13} />
                          Esame {whenText(days)}
                        </span>
                      )}
                    </div>
                    <div className="subject-body">
                      <p className="subject-col-title">
                        <Icon name="lesson" size={14} /> Lezioni
                      </p>
                      {s.lessons.length === 0 ? (
                        <p className="muted small">Nessuna lezione: aggiungile dalla pagina della materia.</p>
                      ) : (
                        <ul className="subject-links">
                          {s.lessons.slice(0, 4).map((l) => (
                            <li key={l.id}>
                              <button className="link truncate" title={l.title} onClick={() => nav({ page: 'subject', id: s.id })}>
                                {l.title}
                              </button>
                              <span className="muted small nowrap">{plural(l.fileCount, 'file', 'file')}</span>
                            </li>
                          ))}
                          {s.lessons.length > 4 && (
                            <li>
                              <button className="link small" onClick={() => nav({ page: 'subject', id: s.id })}>
                                Altre {s.lessons.length - 4} lezioni <Icon name="next" size={13} />
                              </button>
                            </li>
                          )}
                        </ul>
                      )}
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

function PanieriOverview() {
  const nav = useNav()
  const data = useLoad(async () => ({ subjects: await call('dashboardSubjects'), progress: await call('quizProgress') }), [])
  return (
    <Section
      title="Panieri"
      icon="layers"
      actions={
        <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'panieri' })}>
          Tutti i panieri <Icon name="next" size={14} />
        </button>
      }
    >
      <LoadState state={data}>
        {({ subjects, progress }) => {
          const byId = new Map(progress.byPaniere.map((b) => [b.paniereId, b]))
          const all = subjects.flatMap((s) => s.panieri.map((p) => ({ ...p, subjectName: s.name })))
          if (all.length === 0) return <p className="muted">Nessun paniere ancora. Creane uno dalla sezione Panieri.</p>
          return (
            <ul className="paniere-grid">
              {all.slice(0, 8).map((p) => {
                const pr = byId.get(p.id)
                return (
                  <li key={p.id} className="card paniere-card">
                    <button className="paniere-card-head" onClick={() => nav({ page: 'paniere', id: p.id })} title={`${p.name} · ${p.subjectName}`}>
                      <IconBadge name="layers" tone="violet" />
                      <span className="min0">
                        <span className="card-title clamp-2">{p.name}</span>
                        <span className="cell-sub truncate">
                          {p.subjectName} · {plural(p.questionCount, 'domanda', 'domande')}
                        </span>
                      </span>
                    </button>
                    <ProgressBar eligible={pr?.eligible ?? 0} seen={pr?.seen ?? 0} correct={pr?.lastCorrect ?? 0} />
                  </li>
                )
              })}
              {all.length > 8 && (
                <li>
                  <button className="card card-button more-card" onClick={() => nav({ page: 'panieri' })}>
                    Altri {all.length - 8} panieri <Icon name="next" size={14} />
                  </button>
                </li>
              )}
            </ul>
          )
        }}
      </LoadState>
    </Section>
  )
}

/** Anello di avanzamento: affrontate (chiaro) e giuste l'ultima volta (pieno). */
function ProgressRing({ eligible, seen, correct }: { eligible: number; seen: number; correct: number }) {
  const r = 52
  const c = 2 * Math.PI * r
  const f = (n: number) => (eligible === 0 ? 0 : Math.min(1, n / eligible))
  const pct = eligible === 0 ? 0 : Math.round((seen / eligible) * 100)
  return (
    <div className="ring" role="img" aria-label={`${pct}% delle domande affrontate, ${correct} giuste l’ultima volta`}>
      <svg viewBox="0 0 128 128" width="128" height="128" aria-hidden="true">
        <circle cx="64" cy="64" r={r} className="ring-track" />
        <circle cx="64" cy="64" r={r} className="ring-seen" strokeDasharray={`${f(seen) * c} ${c}`} />
        <circle cx="64" cy="64" r={r} className="ring-ok" strokeDasharray={`${f(correct) * c} ${c}`} />
      </svg>
      <span className="ring-label">
        <strong>{pct}%</strong>
        <span>affrontate</span>
      </span>
    </div>
  )
}

/** Prossimi 7 giorni con gli esami: un colpo d'occhio sulla settimana. */
function WeekStrip({ exams }: { exams: Array<{ id: string; date: string | null; subjectId: string; name: string }> }) {
  const nav = useNav()
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    d.setDate(d.getDate() + i)
    return d
  })
  return (
    <div className="week-strip">
      {days.map((d, i) => {
        const iso = isoDay(d)
        const list = exams.filter((e) => e.date === iso)
        return (
          <button key={iso} className={`week-day${i === 0 ? ' today' : ''}${list.length ? ' has' : ''}`} onClick={() => nav({ page: 'calendar', date: iso })} title={list.map((e) => e.name).join(', ') || undefined}>
            <span className="week-wd">{d.toLocaleDateString('it-IT', { weekday: 'short' }).replace('.', '')}</span>
            <span className="week-num">{d.getDate()}</span>
            <span className="ios-day-dots">
              {list.slice(0, 3).map((e) => (
                <span key={e.id} className="ios-dot" style={{ background: subjectColor(e.subjectId) }} />
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function StudyHub() {
  const nav = useNav()
  const toast = useToast()
  const counts = useLoad(() => call('quizSourceCounts', []), [])
  const start = async (source: 'wrong' | 'marked' | 'unseen') => {
    try {
      const v = await call('quizCreate', { kind: 'review', source, count: 20 })
      nav({ page: 'quiz-session', id: v.session.id })
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <section className="bento-card" aria-label="Continua a studiare">
      <div className="bento-head">
        <h2>
          <Icon name="flame" /> Continua a studiare
        </h2>
      </div>
      <LoadState state={counts}>
        {(c) => (
          <div className="action-tiles">
            <button className="action-tile tone-warn" disabled={c.wrong === 0} onClick={() => void start('wrong')}>
              <IconBadge name="repeat" tone="warn" />
              <span className="action-tile-text">
                <strong>Ripassa le sbagliate</strong>
                <span>{plural(c.wrong, 'domanda', 'domande')}</span>
              </span>
            </button>
            <button className="action-tile" disabled={c.unseen === 0} onClick={() => void start('unseen')}>
              <IconBadge name="target" tone="accent" />
              <span className="action-tile-text">
                <strong>Mai affrontate</strong>
                <span>{plural(c.unseen, 'domanda', 'domande')}</span>
              </span>
            </button>
            <button className="action-tile" disabled={c.marked === 0} onClick={() => void start('marked')}>
              <IconBadge name="bookmarked" tone="violet" />
              <span className="action-tile-text">
                <strong>Preferite</strong>
                <span>{plural(c.marked, 'domanda', 'domande')}</span>
              </span>
            </button>
            <button className="action-tile" disabled={c.all === 0} onClick={() => nav({ page: 'study' })}>
              <IconBadge name="bookCheck" tone="teal" />
              <span className="action-tile-text">
                <strong>Lettura</strong>
                <span>Domande con le risposte</span>
              </span>
            </button>
            <button className="action-tile" disabled={c.all === 0} onClick={() => nav({ page: 'quiz' })}>
              <IconBadge name="trophy" tone="success" />
              <span className="action-tile-text">
                <strong>Simulazione</strong>
                <span>Con tempo e punteggio</span>
              </span>
            </button>
            <button className="action-tile" onClick={() => nav({ page: 'import' })}>
              <IconBadge name="upload" tone="muted" />
              <span className="action-tile-text">
                <strong>Importa</strong>
                <span>PDF o CSV</span>
              </span>
            </button>
          </div>
        )}
      </LoadState>
    </section>
  )
}

function ExamsWidget() {
  const nav = useNav()
  const exams = useLoad(() => call('examsAll'), [])
  return (
    <section className="bento-card" aria-label="Esami">
      <div className="bento-head">
        <h2>
          <Icon name="exam" /> Esami
        </h2>
        <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'calendar' })}>
          Calendario <Icon name="next" size={14} />
        </button>
      </div>
      <LoadState state={exams}>
        {(list) => {
          const today = isoDay(new Date())
          const upcoming = list.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))
          const next = upcoming[0]
          const d = next ? daysFromToday(next.date!) : null
          return (
            <>
              {next && d !== null ? (
                <button className="countdown-card" style={{ ['--subject' as string]: subjectColor(next.subjectId) }} onClick={() => nav({ page: 'calendar', date: next.date! })}>
                  <span className="countdown-num">{d}</span>
                  <span className="countdown-unit">{d === 1 ? 'giorno' : 'giorni'}</span>
                  <span className="countdown-info min0">
                    <strong className="truncate" title={next.name}>
                      {next.name}
                    </strong>
                    <span className="truncate">
                      {next.subjectName} · {formatDate(next.date)}
                    </span>
                  </span>
                </button>
              ) : (
                <div className="empty-inline">
                  <p className="muted small">Nessun esame in programma.</p>
                  <button className="btn btn-small" onClick={() => nav({ page: 'exams' })}>
                    <Icon name="plus" size={15} />
                    Aggiungi un esame
                  </button>
                </div>
              )}
              <WeekStrip exams={list} />
              {upcoming.length > 1 && (
                <ul className="upcoming-mini">
                  {upcoming.slice(1, 4).map((e) => (
                    <li key={e.id}>
                      <button className="upcoming-mini-btn" onClick={() => nav({ page: 'calendar', date: e.date! })}>
                        <span className="ios-dot" style={{ background: subjectColor(e.subjectId) }} />
                        <span className="min0 truncate">{e.name}</span>
                        <span className="muted small nowrap">{countdownText(daysFromToday(e.date!))}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )
        }}
      </LoadState>
    </section>
  )
}

export function DashboardPage() {
  const nav = useNav()
  const summary = useLoad(() => call('dashboard'), [])
  const study = useLoad(() => call('quizProgress'), [])
  const now = new Date()
  const dateText = now.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="dashboard">
      <LoadState state={summary}>
        {(s) =>
          s.counts.courses === 0 ? (
            <>
              <PageHeader title="Dashboard" subtitle="Preparati. Esercitati. Supera." icon="dashboard" help="primi-passi" />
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
                  <section className="hero hero-v2" aria-label="Riepilogo dello studio">
                    <div className="hero-text">
                      <p className="hero-date">{dateText.charAt(0).toUpperCase() + dateText.slice(1)}</p>
                      <h1>{greeting()}!</h1>
                      <p>
                        {q.eligible === 0
                          ? 'Aggiungi le risposte alle domande per poterti esercitare con i quiz.'
                          : q.sessions === 0
                            ? `Hai ${plural(q.eligible, 'domanda pronta', 'domande pronte')} per i quiz. È il momento di iniziare.`
                            : `Hai affrontato ${q.seen} domande su ${q.eligible}: ${q.lastCorrect} giuste e ${q.lastWrong} da ripassare.`}
                      </p>
                      <div className="actions">
                        {q.eligible > 0 && (
                          <button className="btn btn-hero" onClick={() => nav({ page: 'quiz' })}>
                            <Icon name="play" />
                            Fai un quiz
                          </button>
                        )}
                        <button className="btn btn-hero-ghost" onClick={() => nav({ page: 'study' })}>
                          <Icon name="bookCheck" />
                          Lettura
                        </button>
                      </div>
                    </div>
                    <div className="hero-ring">
                      <ProgressRing eligible={q.eligible} seen={q.seen} correct={q.lastCorrect} />
                      <ul className="ring-legend">
                        <li>
                          <span className="lg lg-ok" /> {q.lastCorrect} giuste
                        </li>
                        <li>
                          <span className="lg lg-wrong" /> {q.lastWrong} da ripassare
                        </li>
                        <li>
                          <span className="lg lg-seen" /> {q.seen} affrontate
                        </li>
                      </ul>
                    </div>
                  </section>
                )}
              </LoadState>

              <dl className="stats stats-v2" aria-label="Riepilogo dei dati salvati">
                {(
                  [
                    ['Corsi', s.counts.courses, 'course', 'accent', { page: 'courses' }],
                    ['Materie', s.counts.subjects, 'book', 'teal', { page: 'courses' }],
                    ['Panieri', s.counts.panieri, 'layers', 'violet', { page: 'panieri' }],
                    ['Domande', s.counts.questions, 'question', 'accent', { page: 'questions' }],
                    ['Esami', s.counts.exams, 'exam', 'warn', { page: 'exams' }]
                  ] as Array<[string, number, IconName, Tone, Route]>
                ).map(([label, value, icon, tone, route]) => (
                  <div key={label} className="stat stat-link" role="link" tabIndex={0} onClick={() => nav(route)} onKeyDown={(e) => e.key === 'Enter' && nav(route)}>
                    <dt>{label}</dt>
                    <dd>{value.toLocaleString('it-IT')}</dd>
                    <IconBadge name={icon} tone={tone} />
                  </div>
                ))}
              </dl>

              <div className="bento">
                <StudyHub />
                <ExamsWidget />
              </div>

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

              <PanieriOverview />
            </>
          )
        }
      </LoadState>
    </div>
  )
}
