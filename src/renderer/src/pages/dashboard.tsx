import { call } from '../api'
import { EmptyState, LoadState, PageHeader, Section, formatDate, formatDateTime, plural, useLoad } from '../components/ui'
import { useNav } from '../nav'

export function DashboardPage() {
  const nav = useNav()
  const summary = useLoad(() => call('dashboard'), [])

  return (
    <>
      <PageHeader title="Dashboard" subtitle="Preparati. Esercitati. Supera." />
      <LoadState state={summary}>
        {(s) =>
          s.counts.courses === 0 ? (
            <EmptyState
              title="Benvenuto in QUESITA"
              text="Per iniziare crea un corso, aggiungi una materia e un paniere, poi inserisci le tue domande. Tutti i dati restano su questo computer."
              action={
                <button className="btn btn-primary" onClick={() => nav({ page: 'courses' })}>
                  Crea il primo corso
                </button>
              }
            />
          ) : (
            <>
              <dl className="stats" aria-label="Riepilogo dei dati salvati">
                {[
                  ['Corsi', s.counts.courses],
                  ['Materie', s.counts.subjects],
                  ['Panieri', s.counts.panieri],
                  ['Domande', s.counts.questions],
                  ['Esami', s.counts.exams]
                ].map(([label, value]) => (
                  <div key={label} className="stat">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>

              <Section title="Panieri recenti">
                {s.recentPanieri.length === 0 ? (
                  <p className="muted">Nessun paniere ancora. Aprine uno da una materia.</p>
                ) : (
                  <ul className="card-list">
                    {s.recentPanieri.map((p) => (
                      <li key={p.id}>
                        <button className="card card-button" onClick={() => nav({ page: 'paniere', id: p.id })}>
                          <span className="card-title">{p.name}</span>
                          <span className="muted">
                            {p.courseName} › {p.subjectName}
                          </span>
                          <span className="muted small">
                            {plural(p.questionCount, 'domanda', 'domande')} · aggiornato {formatDateTime(p.updatedAt)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Prossimi esami">
                {s.upcomingExams.length === 0 ? (
                  <p className="muted">Nessun esame in programma. Puoi aggiungerli dalla pagina di una materia.</p>
                ) : (
                  <ul className="plain-list">
                    {s.upcomingExams.map((e) => (
                      <li key={e.id}>
                        <button className="link" onClick={() => nav({ page: 'subject', id: e.subjectId })}>
                          {e.subjectName}: {e.name}
                        </button>{' '}
                        <span className="muted">· {formatDate(e.date)}</span>
                      </li>
                    ))}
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
