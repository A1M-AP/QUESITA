/**
 * Statistiche: andamento nel tempo e per materia, domande più sbagliate, preparazione agli esami
 * e tempo di studio. Tutto deriva da risposte e sessioni del timer realmente registrate.
 */
import { useState } from 'react'
import { call, errorMessage } from '../api'
import { Icon, IconBadge } from '../components/icons'
import { EmptyState, LoadState, PageHeader, Section, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'
import { isoDay } from './exams'

const PERIODS = [
  { days: 28, label: '4 settimane' },
  { days: 56, label: '8 settimane' },
  { days: 182, label: '6 mesi' }
] as const

const pct = (n: number, d: number) => (d === 0 ? null : Math.round((n / d) * 100))
const minutesText = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)

function Meter({ n, d, label }: { n: number; d: number; label: string }) {
  const v = d === 0 ? null : (n / d) * 100
  const text = v === null ? '—' : n > 0 && v < 1 ? '<1%' : `${Math.round(v)}%`
  return (
    <span className="meter" title={label}>
      <span className="meter-track" aria-hidden="true">
        <span className="meter-fill" style={{ width: `${v ?? 0}%` }} />
      </span>
      <span className="meter-value">{text}</span>
    </span>
  )
}

/** Andamento settimanale: barre con la percentuale di risposte giuste di ogni settimana. */
function WeekTrend({ weeks, from }: { weeks: Array<{ week: string; correct: number; wrong: number }>; from: string }) {
  const start = new Date(`${from}T12:00:00`)
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  const slots: string[] = []
  for (const d = new Date(start); d <= new Date(); d.setDate(d.getDate() + 7)) slots.push(isoDay(d))
  const by = new Map(weeks.map((w) => [w.week, w]))
  const shown = slots.slice(-12)
  const text = shown
    .map((wk) => {
      const w = by.get(wk)
      const n = w ? w.correct + w.wrong : 0
      return `settimana del ${new Date(`${wk}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}: ${n ? `${pct(w!.correct, n)}% giuste su ${n}` : 'nessuna risposta'}`
    })
    .join('; ')
  return (
    <span className="trend" role="img" aria-label={`Andamento: ${text}`}>
      {shown.map((wk) => {
        const w = by.get(wk)
        const n = w ? w.correct + w.wrong : 0
        const p = n ? (w!.correct / n) * 100 : 0
        return (
          <span
            key={wk}
            className={`trend-bar${n ? '' : ' trend-empty'}${p >= 70 ? ' trend-good' : p < 50 && n ? ' trend-low' : ''}`}
            style={{ height: n ? `${Math.max(8, p)}%` : undefined }}
            title={`Settimana del ${new Date(`${wk}T12:00:00`).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}: ${n ? `${Math.round(p)}% giuste su ${n}` : 'nessuna risposta'}`}
          />
        )
      })}
    </span>
  )
}

export function StatsPage() {
  const nav = useNav()
  const toast = useToast()
  const [period, setPeriod] = useState<number>(56)
  const from = (() => {
    const d = new Date()
    d.setDate(d.getDate() - period + 1)
    return isoDay(d)
  })()
  const data = useLoad(async () => {
    const days = await call('studyDays', from)
    const yearFrom = new Date()
    yearFrom.setDate(yearFrom.getDate() - 400)
    return {
      overview: await call('statsOverview', from),
      days,
      allDays: await call('studyDays', isoDay(yearFrom)),
      plan: await call('studyPlan'),
      progress: await call('quizProgress'),
      timer: await call('timerList', from)
    }
  }, [from])

  return (
    <>
      <PageHeader
        title="Statistiche"
        subtitle="Come stai andando, materia per materia. I numeri vengono solo dalle risposte date e dal tempo registrato con il timer."
        icon="chart"
        tone="teal"
        actions={
          <div className="segmented" role="radiogroup" aria-label="Periodo">
            {PERIODS.map((p) => (
              <button key={p.days} role="radio" aria-checked={period === p.days} className={period === p.days ? 'active' : ''} onClick={() => setPeriod(p.days)}>
                {p.label}
              </button>
            ))}
          </div>
        }
      />
      <LoadState state={data}>
        {({ overview, days, allDays, plan, progress, timer }) => {
          if (progress.answeredTotal === 0 && timer.length === 0) {
            return (
              <EmptyState
                title="Ancora nessun dato"
                text="Le statistiche si riempiono rispondendo ai quiz o alle flashcard e usando il timer di studio (in alto a destra)."
                action={
                  <button className="btn btn-primary" onClick={() => nav({ page: 'quiz' })}>
                    <Icon name="play" />
                    Inizia un quiz
                  </button>
                }
              />
            )
          }
          const answers = days.reduce((n, d) => n + d.correct + d.wrong, 0)
          const correct = days.reduce((n, d) => n + d.correct, 0)
          const minutes = overview.minutesByDay.reduce((n, d) => n + d.minutes, 0)
          const studied = new Set([...allDays.map((d) => d.day), ...overview.minutesByDay.map((d) => d.day)])
          let streak = 0
          let best = 0
          const cursor = new Date()
          cursor.setHours(0, 0, 0, 0)
          if (!studied.has(isoDay(cursor))) cursor.setDate(cursor.getDate() - 1)
          while (studied.has(isoDay(cursor))) {
            streak++
            cursor.setDate(cursor.getDate() - 1)
          }
          // Serie più lunga nell'ultimo anno.
          let run = 0
          const scan = new Date()
          scan.setHours(0, 0, 0, 0)
          scan.setDate(scan.getDate() - 400)
          for (let i = 0; i <= 400; i++) {
            run = studied.has(isoDay(scan)) ? run + 1 : 0
            best = Math.max(best, run)
            scan.setDate(scan.getDate() + 1)
          }
          const byDay = new Map(days.map((d) => [d.day, d]))
          const minBy = new Map(overview.minutesByDay.map((d) => [d.day, d.minutes]))
          const chartDays = Math.min(period, 42)
          const last = Array.from({ length: chartDays }, (_, i) => {
            const d = new Date()
            d.setHours(0, 0, 0, 0)
            d.setDate(d.getDate() - chartDays + 1 + i)
            const iso = isoDay(d)
            return { iso, d, c: byDay.get(iso)?.correct ?? 0, w: byDay.get(iso)?.wrong ?? 0, m: minBy.get(iso) ?? 0 }
          })
          const max = Math.max(1, ...last.map((x) => x.c + x.w))
          return (
            <>
              <dl className="stats" aria-label="In sintesi">
                <div className="stat">
                  <dt>Giorni di fila</dt>
                  <dd>
                    {streak} <span className="muted small">(record {best})</span>
                  </dd>
                  <IconBadge name="flame" tone="warn" />
                </div>
                <div className="stat">
                  <dt title="Risposte date nel periodo scelto">Risposte</dt>
                  <dd>{answers}</dd>
                  <IconBadge name="quiz" tone="violet" />
                </div>
                <div className="stat">
                  <dt title="Risposte giuste nel periodo scelto">Giuste</dt>
                  <dd>{answers ? `${pct(correct, answers)}%` : '—'}</dd>
                  <IconBadge name="ok" tone="success" />
                </div>
                <div className="stat">
                  <dt title="Tempo registrato con il timer nel periodo scelto">Con il timer</dt>
                  <dd>{minutesText(minutes)}</dd>
                  <IconBadge name="timer" tone="teal" />
                </div>
                <div className="stat">
                  <dt title="Domande a cui hai risposto bene l’ultima volta">Le sai</dt>
                  <dd>
                    {progress.lastCorrect} <span className="muted small">su {progress.eligible}</span>
                  </dd>
                  <IconBadge name="target" tone="accent" />
                </div>
              </dl>

              <Section title={`Ultimi ${chartDays} giorni`} icon="chart">
                <div className="panel">
                  <div className="bars bars-wide" role="img" aria-label={`Risposte giuste e sbagliate negli ultimi ${chartDays} giorni`}>
                    {last.map((x, i) => (
                      <div
                        key={x.iso}
                        className="bar-col"
                        title={`${x.d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}: ${x.c} giuste, ${x.w} sbagliate${x.m ? `, ${minutesText(x.m)} di studio` : ''}`}
                      >
                        <div className="bar-stack" style={{ height: `${((x.c + x.w) / max) * 100}%` }}>
                          {x.w > 0 && <span className="bar-wrong" style={{ flexGrow: x.w }} />}
                          {x.c > 0 && <span className="bar-ok" style={{ flexGrow: x.c }} />}
                        </div>
                        <span className={`bar-time${x.m ? ' on' : ''}`} aria-hidden="true" />
                        <span className="bar-label">{(chartDays - 1 - i) % 7 === 0 ? x.d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) : ''}</span>
                      </div>
                    ))}
                  </div>
                  <p className="bars-legend small">
                    <span className="lg lg-ok" /> Giuste <span className="lg lg-wrong" /> Sbagliate <span className="lg lg-time" /> Giorno con il timer
                  </p>
                  <table className="sr-only">
                    <caption>Risposte e tempo di studio per giorno</caption>
                    <tbody>
                      {last.map((x) => (
                        <tr key={x.iso}>
                          <th scope="row">{x.iso}</th>
                          <td>{x.c} giuste</td>
                          <td>{x.w} sbagliate</td>
                          <td>{x.m} minuti</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>

              <Section title="Per materia" icon="book">
                {overview.subjects.length === 0 ? (
                  <p className="muted">Nessuna materia con domande per i quiz.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="table stats-table">
                      <thead>
                        <tr>
                          <th scope="col">Materia</th>
                          <th scope="col" title="Domande affrontate almeno una volta">
                            Affrontate
                          </th>
                          <th scope="col" title="Giuste l’ultima volta, sul totale delle domande con risposta">
                            Le sai
                          </th>
                          <th scope="col" title="Risposte giuste nel periodo scelto">
                            Giuste nel periodo
                          </th>
                          <th scope="col">Andamento settimanale</th>
                          <th scope="col">Tempo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.subjects.map((s) => (
                          <tr key={s.subjectId ?? 'free'}>
                            <th scope="row">
                              {s.subjectId ? (
                                <button className="link" onClick={() => nav({ page: 'subject', id: s.subjectId! })}>
                                  {s.subjectName}
                                </button>
                              ) : (
                                <span>Panieri senza materia</span>
                              )}
                              {s.courseName && <span className="muted small block">{s.courseName}</span>}
                            </th>
                            <td>
                              <Meter n={s.seen} d={s.eligible} label={`${s.seen} su ${s.eligible}`} />
                            </td>
                            <td>
                              <Meter n={s.lastCorrect} d={s.eligible} label={`${s.lastCorrect} su ${s.eligible}`} />
                            </td>
                            <td>{s.answers ? <span>{pct(s.correct, s.answers)}% <span className="muted small">su {s.answers}</span></span> : <span className="muted">—</span>}</td>
                            <td>
                              <WeekTrend weeks={s.weeks} from={from} />
                            </td>
                            <td className="nowrap">{s.minutes ? minutesText(s.minutes) : <span className="muted">—</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Section>

              <div className="stats-grid">
                <Section title="Preparazione agli esami" icon="exam">
                  {plan.length === 0 ? (
                    <p className="muted">Nessun esame in programma. Aggiungi la data di un appello nella sezione Esami.</p>
                  ) : (
                    <ul className="readiness">
                      {plan.map((p) => {
                        return (
                          <li key={p.examId} className="panel">
                            <div className="readiness-head">
                              <strong className="truncate">{p.examName}</strong>
                              <span className="muted small nowrap">{p.daysLeft === 0 ? 'oggi' : `tra ${plural(p.daysLeft, 'giorno', 'giorni')}`}</span>
                            </div>
                            <span className="muted small">{p.subjectName}</span>
                            <Meter n={p.mastered} d={p.eligible} label={`${p.mastered} domande su ${p.eligible}`} />
                            <p className="small">
                              {p.eligible === 0
                                ? 'Nessuna domanda con risposta nei panieri della materia.'
                                : p.remaining === 0
                                  ? 'Hai risposto bene a tutte le domande l’ultima volta. Continua con il ripasso.'
                                  : `Sai ${p.mastered} domande su ${p.eligible}. Ne mancano ${p.remaining}: circa ${p.perDay} al giorno.`}
                            </p>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                  <p className="muted small">
                    La percentuale indica le domande a cui hai risposto bene l’ultima volta: è un’indicazione, non una previsione del voto.
                  </p>
                </Section>

                <Section title="Domande sbagliate più spesso" icon="warn">
                  {overview.mostWrong.length === 0 ? (
                    <p className="muted">Nessuna domanda sbagliata finora.</p>
                  ) : (
                    <ol className="wrong-list">
                      {overview.mostWrong.map((q) => (
                        <li key={q.questionId}>
                          <button className="link clamp-2" onClick={() => nav({ page: 'question', id: q.questionId })}>
                            {q.text}
                          </button>
                          <span className="muted small">
                            {plural(q.wrong, 'volta sbagliata', 'volte sbagliata')}
                            {q.correct ? `, ${plural(q.correct, 'giusta', 'giuste')}` : ''} · {q.subjectName || q.paniereName}
                            {q.lastOutcome === 'correct' && ' · l’ultima volta giusta'}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </Section>
              </div>

              <Section title="Sessioni del timer" icon="timer">
                {timer.length === 0 ? (
                  <p className="muted">Nessuna sessione nel periodo. Avvia il timer dalla barra in alto.</p>
                ) : (
                  <ul className="timer-list">
                    {timer.slice(0, 20).map((t) => (
                      <li key={t.id}>
                        <span className="nowrap">
                          {new Date(t.startedAt).toLocaleString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <strong className="nowrap">{minutesText(t.minutes)}</strong>
                        <span className="muted truncate">{[t.subjectName, t.label].filter(Boolean).join(' · ') || 'Studio'}</span>
                        <button
                          className="btn btn-small btn-ghost btn-icon btn-danger-ghost"
                          aria-label="Elimina questa sessione"
                          title="Elimina"
                          onClick={async () => {
                            try {
                              await call('timerDelete', t.id)
                              data.reload()
                            } catch (e) {
                              toast(errorMessage(e), 'error')
                            }
                          }}
                        >
                          <Icon name="trash" size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </>
          )
        }}
      </LoadState>
    </>
  )
}
