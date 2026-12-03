import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { call, errorMessage } from '../api'
import { Icon, IconBadge, type IconName, type Tone } from '../components/icons'
import { EmptyState, LoadState, PageHeader, Section, formatDate, plural, useLoad, useToast } from '../components/ui'
import { useNav, type Route } from '../nav'
import { agendaItems, countdownText, nextPerSeries, daysFromToday, isoDay, KIND_STYLE, Place, subjectColor, timeText, type AgendaItem } from './exams'
import { AGENDA_KIND_LABEL } from '../../../core/model'
import { ProgressBar, paniereWhere } from './panieri'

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
  const data = useLoad(async () => ({ panieri: await call('listAllPanieri'), progress: await call('quizProgress') }), [])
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
        {({ panieri, progress }) => {
          const byId = new Map(progress.byPaniere.map((b) => [b.paniereId, b]))
          if (panieri.length === 0) return <p className="muted">Nessun paniere ancora. Importa un file di domande per crearne uno.</p>
          return (
            <ul className="paniere-grid">
              {panieri.slice(0, 8).map((p) => {
                const pr = byId.get(p.id)
                const where = paniereWhere(p)
                return (
                  <li key={p.id} className="card paniere-card">
                    <button className="paniere-card-head" onClick={() => nav({ page: 'paniere', id: p.id })} title={where ? `${p.name} · ${where}` : p.name}>
                      <IconBadge name="layers" tone="violet" />
                      <span className="min0">
                        <span className="card-title clamp-2">{p.name}</span>
                        <span className="cell-sub truncate">
                          {p.subjectName || p.courseName || 'Paniere libero'} · {plural(p.questionCount, 'domanda', 'domande')}
                        </span>
                      </span>
                    </button>
                    <ProgressBar eligible={pr?.eligible ?? 0} seen={pr?.seen ?? 0} correct={pr?.lastCorrect ?? 0} />
                  </li>
                )
              })}
              {panieri.length > 8 && (
                <li>
                  <button className="card card-button more-card" onClick={() => nav({ page: 'panieri' })}>
                    Altri {panieri.length - 8} panieri <Icon name="next" size={14} />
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

/** Prossimi 7 giorni con esami e impegni: un colpo d'occhio sulla settimana. */
function WeekStrip({ items }: { items: AgendaItem[] }) {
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
        const list = items.filter((e) => e.date === iso)
        return (
          <button key={iso} className={`week-day${i === 0 ? ' today' : ''}${list.length ? ' has' : ''}`} onClick={() => nav({ page: 'calendar', date: iso })} title={list.map((e) => e.title).join(', ') || undefined}>
            <span className="week-wd">{d.toLocaleDateString('it-IT', { weekday: 'short' }).replace('.', '')}</span>
            <span className="week-num">{d.getDate()}</span>
            <span className="ios-day-dots">
              {list.slice(0, 3).map((e) => (
                <span key={e.id} className="ios-dot" style={{ background: e.color }} />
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
  const start = async (source: 'due' | 'wrong' | 'marked' | 'unseen') => {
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
            <button
              className="action-tile action-tile-hero"
              disabled={c.due === 0}
              onClick={() => void start('due')}
              title="Ripetizione spaziata: le sbagliate e quelle giuste che è ora di ripassare"
            >
              <IconBadge name="zap" tone="accent" />
              <span className="action-tile-text">
                <strong>Ripasso di oggi</strong>
                <span>{c.due === 0 ? 'Niente da ripassare' : plural(c.due, 'domanda', 'domande')}</span>
              </span>
            </button>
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
          </div>
        )}
      </LoadState>
    </section>
  )
}

function AgendaWidget() {
  const nav = useNav()
  const data = useLoad(async () => ({ exams: await call('examsAll'), events: await call('listAgenda', isoDay(new Date())) }), [])
  return (
    <section className="bento-card" aria-label="Agenda">
      <div className="bento-head">
        <h2>
          <Icon name="calendar" /> Agenda
        </h2>
        <span className="bento-head-actions">
          <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'calendar' })}>
            Calendario <Icon name="next" size={14} />
          </button>
        </span>
      </div>
      <LoadState state={data}>
        {({ exams, events }) => {
          const today = isoDay(new Date())
          const upcomingExams = exams.filter((e) => e.date && e.date >= today).sort((a, b) => a.date!.localeCompare(b.date!))
          const next = upcomingExams[0]
          const d = next ? daysFromToday(next.date!) : null
          const items = agendaItems(exams, events).filter((it) => it.date >= today)
          const soon = nextPerSeries(items.filter((it) => daysFromToday(it.date) <= 7 && !(it.type === 'exam' && it.id === next?.id))).slice(0, 4)
          return (
            <>
              {next && d !== null && (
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
              )}
              <WeekStrip items={items} />
              {soon.length > 0 ? (
                <ul className="agenda-mini">
                  {soon.map((it) => (
                    <li key={it.id}>
                      <button className="agenda-mini-btn" style={{ ['--kind' as string]: it.color }} onClick={() => nav({ page: 'calendar', date: it.date })}>
                        <span className="agenda-mini-when">
                          <strong>{countdownText(daysFromToday(it.date))}</strong>
                          <span>{it.type === 'event' ? timeText(it.event) : 'Esame'}</span>
                        </span>
                        <span className="min0 agenda-mini-what">
                          <span className="truncate" title={it.title}>
                            {it.title}
                          </span>
                          <span className="muted small truncate">
                            {it.type === 'event' ? AGENDA_KIND_LABEL[it.event.kind] : it.exam.subjectName}
                          </span>
                        </span>
                        {it.type === 'event' && <Icon name={KIND_STYLE[it.event.kind].icon} size={15} />}
                      </button>
                      {it.type === 'event' && it.event.location && daysFromToday(it.date) === 0 && <Place text={it.event.location} />}
                    </li>
                  ))}
                </ul>
              ) : (
                !next && <p className="muted small">Niente in programma questa settimana.</p>
              )}
              <div className="agenda-add">
                <button className="btn btn-small" onClick={() => nav({ page: 'calendar' })}>
                  <Icon name="calendarAdd" size={15} />
                  Aggiungi un impegno
                </button>
              </div>
            </>
          )
        }}
      </LoadState>
    </section>
  )
}

/** Piano di studio: per ogni esame in arrivo, quante domande fare al giorno per arrivarci pronti. */
function StudyPlanWidget() {
  const nav = useNav()
  const toast = useToast()
  const plan = useLoad(() => call('studyPlan'), [])
  const start = async (paniereIds: string[], count: number) => {
    try {
      const v = await call('quizCreate', { kind: 'practice', paniereIds, count: Math.max(5, Math.min(100, count)) })
      nav({ page: 'quiz-session', id: v.session.id })
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }
  return (
    <LoadState state={plan}>
      {(list) =>
        list.length === 0 ? null : (
          <section className="bento-card" aria-label="Piano di studio">
            <div className="bento-head">
              <h2>
                <Icon name="route" /> Piano di studio
              </h2>
            </div>
            <ul className="plan-list">
              {list.slice(0, 3).map((p) => (
                <li key={p.examId} className="plan-item">
                  <div className="plan-top">
                    <span className="min0">
                      <strong className="truncate" title={p.examName}>
                        {p.subjectName}
                      </strong>
                      <span className="muted small truncate">
                        {p.examName} · {countdownText(p.daysLeft).toLowerCase()}
                      </span>
                    </span>
                    {p.eligible > 0 && p.remaining > 0 && (
                      <button className="btn btn-small btn-primary" onClick={() => void start(p.paniereIds, p.perDay)}>
                        <Icon name="play" size={14} />
                        {p.perDay} oggi
                      </button>
                    )}
                  </div>
                  {p.eligible === 0 ? (
                    <p className="muted small">Nessuna domanda con risposta nei panieri di questa materia.</p>
                  ) : (
                    <>
                      <div className="pbar-track" role="img" aria-label={`${p.mastered} domande giuste su ${p.eligible}`}>
                        <div className="pbar-ok" style={{ width: `${(p.mastered / p.eligible) * 100}%` }} />
                      </div>
                      <p className="muted small">
                        {p.remaining === 0
                          ? 'Tutte giuste l’ultima volta: continua con il ripasso.'
                          : `${p.mastered} giuste su ${p.eligible}: ${plural(p.perDay, 'domanda', 'domande')} al giorno per finire in tempo.`}
                      </p>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )
      }
    </LoadState>
  )
}

/** Ultimi 14 giorni: risposte giuste e sbagliate per giorno, serie di giorni di studio e panieri più deboli. */
function ActivityWidget() {
  const nav = useNav()
  const data = useLoad(async () => {
    const from = new Date()
    from.setDate(from.getDate() - 60)
    return { days: await call('studyDays', isoDay(from)), progress: await call('quizProgress') }
  }, [])
  return (
    <LoadState state={data}>
      {({ days, progress }) => {
        if (progress.answeredTotal === 0) return null
        const byDay = new Map(days.map((d) => [d.day, d]))
        const last = Array.from({ length: 14 }, (_, i) => {
          const d = new Date()
          d.setHours(0, 0, 0, 0)
          d.setDate(d.getDate() - 13 + i)
          const iso = isoDay(d)
          return { iso, d, c: byDay.get(iso)?.correct ?? 0, w: byDay.get(iso)?.wrong ?? 0 }
        })
        const max = Math.max(1, ...last.map((x) => x.c + x.w))
        // Serie: giorni consecutivi di studio fino a oggi (o fino a ieri, se oggi non hai ancora studiato).
        let streak = 0
        const cursor = new Date()
        cursor.setHours(0, 0, 0, 0)
        if (!byDay.has(isoDay(cursor))) cursor.setDate(cursor.getDate() - 1)
        while (byDay.has(isoDay(cursor))) {
          streak++
          cursor.setDate(cursor.getDate() - 1)
        }
        const week = last.slice(7).reduce((n, x) => n + x.c + x.w, 0)
        const weekOk = last.slice(7).reduce((n, x) => n + x.c, 0)
        const weak = progress.byPaniere
          .filter((b) => b.lastCorrect + b.lastWrong >= 5)
          .map((b) => ({ ...b, rate: b.lastCorrect / (b.lastCorrect + b.lastWrong) }))
          .sort((a, b) => a.rate - b.rate)
          .slice(0, 3)
        return (
          <section className="bento-card" aria-label="Attività">
            <div className="bento-head">
              <h2>
                <Icon name="chart" /> Attività
              </h2>
              <button className="btn btn-small btn-ghost" onClick={() => nav({ page: 'stats' })}>
                Statistiche
                <Icon name="forward" size={14} />
              </button>
            </div>
            <div className="activity-kpis">
              <div>
                <strong>{streak}</strong>
                <span>{streak === 1 ? 'giorno di fila' : 'giorni di fila'}</span>
              </div>
              <div>
                <strong>{week}</strong>
                <span>risposte in 7 giorni</span>
              </div>
              <div>
                <strong>{week ? `${Math.round((weekOk / week) * 100)}%` : '—'}</strong>
                <span>giuste in 7 giorni</span>
              </div>
            </div>
            <div className="bars" role="img" aria-label="Risposte giuste e sbagliate negli ultimi 14 giorni">
              {last.map((x) => (
                <div key={x.iso} className="bar-col" title={`${x.d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}: ${x.c} giuste, ${x.w} sbagliate`}>
                  <div className="bar-stack" style={{ height: `${((x.c + x.w) / max) * 100}%` }}>
                    {x.w > 0 && <span className="bar-wrong" style={{ flexGrow: x.w }} />}
                    {x.c > 0 && <span className="bar-ok" style={{ flexGrow: x.c }} />}
                  </div>
                  <span className="bar-label">{x.d.getDate()}</span>
                </div>
              ))}
            </div>
            <p className="bars-legend small">
              <span className="lg lg-ok" /> Giuste <span className="lg lg-wrong" /> Sbagliate
            </p>
            <table className="sr-only">
              <caption>Risposte per giorno</caption>
              <tbody>
                {last.map((x) => (
                  <tr key={x.iso}>
                    <th scope="row">{x.iso}</th>
                    <td>{x.c} giuste</td>
                    <td>{x.w} sbagliate</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {weak.length > 0 && (
              <div className="weak-list">
                <p className="eyebrow">Da rinforzare</p>
                <ul>
                  {weak.map((b) => (
                    <li key={b.paniereId}>
                      <button className="link truncate" onClick={() => nav({ page: 'paniere', id: b.paniereId })} title={b.paniereName}>
                        {b.paniereName}
                      </button>
                      <span className="muted small nowrap">{Math.round(b.rate * 100)}% giuste</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )
      }}
    </LoadState>
  )
}

/** Riquadri della dashboard: l'utente sceglie quali mostrare, dove metterli e quanto farli grandi. */
const WIDGETS: Array<{ id: string; label: string; w: number }> = [
  { id: 'hero', label: 'Benvenuto e progressi', w: 12 },
  { id: 'counts', label: 'Numeri (corsi, materie, panieri…)', w: 12 },
  { id: 'study', label: 'Continua a studiare', w: 7 },
  { id: 'agenda', label: 'Agenda', w: 5 },
  { id: 'plan', label: 'Piano di studio', w: 7 },
  { id: 'activity', label: 'Attività', w: 5 },
  { id: 'steps', label: 'Primi passi', w: 12 },
  { id: 'subjects', label: 'Materie', w: 12 },
  { id: 'panieri', label: 'Panieri', w: 12 }
]
type Cell = { id: string; w: number; h: number | null }
const COLS = 12
const MIN_W = 3
const MIN_H = 120
const STEP_H = 20
const DEFAULT_LAYOUT: Cell[] = WIDGETS.map((w) => ({ id: w.id, w: w.w, h: null }))
const widgetLabel = (id: string) => WIDGETS.find((w) => w.id === id)?.label ?? id
const defaultW = (id: string) => WIDGETS.find((w) => w.id === id)?.w ?? COLS
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** Legge la disposizione salvata (anche nel vecchio formato, solo identificativi). */
export function normalizeLayout(saved: Array<string | Cell> | null | undefined): Cell[] {
  if (!saved) return DEFAULT_LAYOUT
  const out: Cell[] = []
  for (const x of saved) {
    const c = typeof x === 'string' ? { id: x, w: defaultW(x), h: null } : x
    if (WIDGETS.some((w) => w.id === c.id) && !out.some((o) => o.id === c.id)) {
      out.push({ id: c.id, w: clamp(Math.round(c.w), MIN_W, COLS), h: c.h === null ? null : Math.max(MIN_H, c.h) })
    }
  }
  return out
}
const sameLayout = (a: Cell[], b: Cell[]) => a.length === b.length && a.every((c, i) => c.id === b[i]!.id && c.w === b[i]!.w && c.h === b[i]!.h)

function CustomDashboard({ widgets }: { widgets: Record<string, ReactNode> }) {
  const toast = useToast()
  const [layout, setLayout] = useState<Cell[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null)
  const [resizing, setResizing] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const latest = useRef<Cell[] | null>(null)
  latest.current = layout
  useEffect(() => {
    call('getSettings')
      .then((s) => setLayout(normalizeLayout(s.dashboardLayout)))
      .catch(() => setLayout(DEFAULT_LAYOUT))
  }, [])
  if (!layout) return null

  const save = (next: Cell[] | null) => {
    setLayout(next ?? DEFAULT_LAYOUT)
    call('updateSettings', { dashboardLayout: next }).catch((e) => toast(errorMessage(e), 'error'))
  }
  const ids = layout.map((c) => c.id)
  const move = (id: string, dir: -1 | 1) => {
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= layout.length) return
    const next = [...layout]
    ;[next[i], next[j]] = [next[j]!, next[i]!]
    save(next)
  }
  const moveTo = (id: string, target: string, after: boolean) => {
    if (id === target) return
    const cell = layout.find((c) => c.id === id)!
    const rest = layout.filter((c) => c.id !== id)
    const k = rest.findIndex((c) => c.id === target)
    if (k < 0) return
    rest.splice(after ? k + 1 : k, 0, cell)
    save(rest)
  }
  const resize = (id: string, patch: Partial<Cell>, persist = true) => {
    const next = layout.map((c) => (c.id === id ? { ...c, ...patch } : c))
    if (persist) save(next)
    else setLayout(next)
  }
  const hidden = WIDGETS.map((w) => w.id).filter((id) => !ids.includes(id))
  const isDefault = sameLayout(layout, DEFAULT_LAYOUT)

  /** Trascinando l'angolo: larghezza agganciata alle 12 colonne, altezza a passi di 20 px. */
  const startResize = (e: ReactPointerEvent<HTMLElement>, cell: Cell) => {
    const frame = (e.currentTarget as HTMLElement).closest('.dash-cell') as HTMLElement | null
    const grid = gridRef.current
    if (!frame || !grid) return
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0
    const colW = (grid.clientWidth - gap * (COLS - 1)) / COLS
    const box = frame.getBoundingClientRect()
    let last = { w: cell.w, h: cell.h }
    setResizing(cell.id)
    const onMove = (ev: PointerEvent) => {
      const w = clamp(Math.round((ev.clientX - box.left + gap) / (colW + gap)), MIN_W, COLS)
      const h = Math.max(MIN_H, Math.round((ev.clientY - box.top) / STEP_H) * STEP_H)
      if (w !== last.w || h !== last.h) {
        last = { w, h }
        setLayout((cur) => cur && cur.map((c) => (c.id === cell.id ? { ...c, w, h } : c)))
      }
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      setResizing(null)
      // Il riquadro mostra la nuova misura durante il trascinamento; si salva al rilascio.
      setTimeout(() => {
        if (latest.current) call('updateSettings', { dashboardLayout: latest.current }).catch((err) => toast(errorMessage(err), 'error'))
      }, 0)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  const cellStyle = (c: Cell): CSSProperties => ({
    gridColumn: `span ${c.w}`,
    ...(c.h !== null ? { height: c.h } : {})
  })

  const frame = (c: Cell) => {
    const { id } = c
    if (!editing) {
      return (
        <div key={id} className={`dash-cell${c.h !== null ? ' dash-cell-fixed' : ''}`} style={cellStyle(c)}>
          {widgets[id]}
        </div>
      )
    }
    const dropHere = drop?.id === id && dragId !== id
    return (
      <div
        key={id}
        className={`dash-cell widget-frame${dragId === id ? ' widget-dragging' : ''}${dropHere ? (drop!.after ? ' drop-after' : ' drop-before') : ''}${resizing === id ? ' widget-resizing' : ''}`}
        style={cellStyle(c)}
        onDragOver={(e) => {
          if (!dragId || dragId === id) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          const r = e.currentTarget.getBoundingClientRect()
          // Nella metà destra (o in basso per i riquadri larghi) si inserisce dopo.
          const after = c.w >= COLS ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2
          if (drop?.id !== id || drop.after !== after) setDrop({ id, after })
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null) && drop?.id === id) setDrop(null)
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (dragId && drop) moveTo(dragId, drop.id, drop.after)
          setDragId(null)
          setDrop(null)
        }}
      >
        <div
          className="widget-bar"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', id)
            setDragId(id)
          }}
          onDragEnd={() => {
            setDragId(null)
            setDrop(null)
          }}
          title="Trascina per spostare il riquadro"
        >
          <span className="widget-grip" aria-hidden="true">
            ⋮⋮
          </span>
          <span className="widget-name">{widgetLabel(id)}</span>
          <button className="btn btn-small btn-ghost" onClick={() => move(id, -1)} disabled={ids[0] === id} aria-label={`Sposta prima ${widgetLabel(id)}`} title="Sposta prima">
            <Icon name="up" size={16} />
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => move(id, 1)} disabled={ids.at(-1) === id} aria-label={`Sposta dopo ${widgetLabel(id)}`} title="Sposta dopo">
            <Icon name="down" size={16} />
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => resize(id, { w: Math.max(MIN_W, c.w - 1) })} disabled={c.w <= MIN_W} aria-label={`Più stretto ${widgetLabel(id)}`} title="Più stretto">
            <Icon name="minus" size={16} />
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => resize(id, { w: Math.min(COLS, c.w + 1) })} disabled={c.w >= COLS} aria-label={`Più largo ${widgetLabel(id)}`} title="Più largo">
            <Icon name="plus" size={16} />
          </button>
          {c.h !== null && (
            <button className="btn btn-small btn-ghost" onClick={() => resize(id, { h: null })} aria-label={`Altezza automatica ${widgetLabel(id)}`} title="Altezza automatica">
              <Icon name="expand" size={16} />
            </button>
          )}
          <button className="btn btn-small btn-ghost" onClick={() => save(layout.filter((x) => x.id !== id))} aria-label={`Togli ${widgetLabel(id)}`} title="Togli dalla dashboard">
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="widget-body">{widgets[id]}</div>
        <span className="widget-size" aria-hidden="true">
          {c.w}/{COLS}
          {c.h !== null ? ` · ${c.h}px` : ''}
        </span>
        <span
          className="widget-resize"
          onPointerDown={(e) => startResize(e, c)}
          title="Trascina per ingrandire o rimpicciolire"
          aria-hidden="true"
        />
      </div>
    )
  }

  return (
    <>
      <div className="dash-tools">
        {editing ? (
          <>
            <button className="btn btn-small" onClick={() => save(null)} disabled={isDefault} title="Torna ai riquadri, all’ordine e alle dimensioni iniziali">
              <Icon name="reset" size={16} />
              Ripristina predefinita
            </button>
            <button className="btn btn-small btn-primary" onClick={() => setEditing(false)}>
              <Icon name="check" size={16} />
              Fatto
            </button>
          </>
        ) : (
          <button className="btn btn-small btn-ghost" onClick={() => setEditing(true)} title="Scegli quali riquadri vedere, dove e quanto grandi">
            <Icon name="settings" size={16} />
            Personalizza
          </button>
        )}
      </div>
      {editing && (
        <div className="widget-add panel">
          <strong>Riquadri nascosti</strong>
          {hidden.length === 0 ? (
            <span className="muted small">
              Sono tutti visibili. Trascina un riquadro dalla sua barra per spostarlo, dall’angolo in basso a destra per cambiarne la dimensione; ✕ lo toglie.
            </span>
          ) : (
            hidden.map((id) => (
              <button key={id} className="btn btn-small" onClick={() => save([...layout, { id, w: defaultW(id), h: null }])}>
                <Icon name="plus" size={16} />
                {widgetLabel(id)}
              </button>
            ))
          )}
        </div>
      )}
      {layout.length === 0 && !editing && (
        <EmptyState icon="dashboard" title="Dashboard vuota" text="Hai tolto tutti i riquadri: premi Personalizza per aggiungerli di nuovo." />
      )}
      <div ref={gridRef} className={`dash-grid${editing ? ' dash-grid-editing' : ''}`}>
        {layout.map(frame)}
      </div>
    </>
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
          s.counts.courses === 0 && s.counts.panieri === 0 ? (
            <>
              <PageHeader title="Dashboard" subtitle="Preparati. Esercitati. Supera." icon="dashboard" help="primi-passi" />
              <section className="hero" aria-label="Benvenuto">
                <div>
                  <h2>Benvenuto in QUESITA</h2>
                  <p>
                    Importa un file di domande ed esercitati subito con quiz e simulazioni: corsi e materie sono facoltativi. Tutti i dati
                    restano su questo computer.
                  </p>
                </div>
                <div className="actions">
                  <button className="btn btn-primary" onClick={() => nav({ page: 'import' })}>
                    <Icon name="upload" />
                    Importa un file di domande
                  </button>
                  <button className="btn" onClick={() => nav({ page: 'courses' })}>
                    <Icon name="course" />
                    Organizza per corsi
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
                text="1. Importa un PDF o CSV di domande (diventa un paniere). 2. Controlla l’anteprima e salva. 3. Esercitati con i quiz."
              />
            </>
          ) : (
            <>
              <CustomDashboard
                widgets={{
                  hero: (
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
                  ),
                  counts: (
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
                  ),
                  study: <StudyHub />,
                  agenda: <AgendaWidget />,
                  plan: <StudyPlanWidget />,
                  activity: <ActivityWidget />,
                  steps: (
              <LoadState state={study}>
                {(q) => {
                  const steps = [
                    { done: s.counts.questions > 0, title: 'Aggiungi domande', text: 'Importandole da CSV o PDF, o a mano.', route: { page: 'import' as const } },
                    { done: q.sessions > 0, title: 'Fai il primo quiz', text: 'Anche solo 5 domande.', route: { page: 'quiz' as const } },
                    { done: s.counts.exams > 0, title: 'Segna il tuo esame', text: 'Avrai conto alla rovescia e piano di studio.', route: { page: 'exams' as const } }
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
                  ),
                  subjects: <SubjectsOverview />,
                  panieri: <PanieriOverview />
                }}
              />
            </>
          )
        }
      </LoadState>
    </div>
  )
}
