/**
 * Lettura: tutte le domande con la risposta esatta indicata dalla fonte, da leggere, ascoltare o stampare.
 * Non crea sessioni e non cambia i progressi; le preferite si possono segnare da qui.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { QUIZ_SOURCE_LABEL, QUIZ_SOURCES, type QuizSource, type StudyItem } from '../../../core/quiz/types'
import { STATE_LABEL } from '../../../core/verification/types'
import { call, errorMessage } from '../api'
import { Icon } from '../components/icons'
import { EmptyState, LoadState, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'

const RATES = [1, 1.25, 1.5, 1.75, 2]

/** Testo letto ad alta voce: domanda e risposta esatta. */
function speechText(i: StudyItem, n: number): string {
  const answer =
    i.kind === 'multiple_choice'
      ? i.options
          .filter((o) => o.correct)
          .map((o) => `${o.letter}: ${o.text}`)
          .join('. ')
      : i.referenceAnswer
  return `Domanda ${n}. ${i.text}. Risposta: ${answer}.`
}

function italianVoice(): SpeechSynthesisVoice | null {
  const voices = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices()
  return voices.find((v) => v.lang.toLowerCase().startsWith('it')) ?? null
}

export function StudyPage({ paniereId, source: initialSource }: { paniereId?: string; source?: QuizSource }) {
  const nav = useNav()
  const toast = useToast()
  const progress = useLoad(() => call('quizProgress'), [])
  const [paniereIds, setPaniereIds] = useState<string[]>(paniereId ? [paniereId] : [])
  const [source, setSource] = useState<QuizSource>(initialSource ?? 'all')
  const [keywordInput, setKeywordInput] = useState('')
  const [keyword, setKeyword] = useState('')
  const [hideAnswers, setHideAnswers] = useState(false)
  const [shown, setShown] = useState<Set<string>>(new Set())
  const [rate, setRate] = useState(1)
  const [speaking, setSpeaking] = useState<number | null>(null)
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const stopRef = useRef(false)

  // Cerca mentre scrivi, con una breve attesa.
  useEffect(() => {
    const t = setTimeout(() => setKeyword(keywordInput.trim()), 300)
    return () => clearTimeout(t)
  }, [keywordInput])

  const list = useLoad(() => call('studyList', { paniereIds, source, keyword }), [paniereIds.join(','), source, keyword])
  const counts = useLoad(() => call('quizSourceCounts', paniereIds, keyword), [paniereIds.join(','), keyword])
  const items = useMemo(() => list.data?.items ?? [], [list.data])
  const ttsAvailable = typeof speechSynthesis !== 'undefined'

  const stop = () => {
    stopRef.current = true
    if (ttsAvailable) speechSynthesis.cancel()
    setSpeaking(null)
  }
  useEffect(() => stop, [])
  useEffect(() => stop(), [paniereIds.join(','), source, keyword])

  const speakFrom = (start: number) => {
    if (!ttsAvailable) return
    stopRef.current = false
    speechSynthesis.cancel()
    const voice = italianVoice()
    const next = (n: number) => {
      if (stopRef.current || n >= items.length) {
        setSpeaking(null)
        return
      }
      setSpeaking(n)
      document.getElementById(`study-${items[n]!.questionId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const u = new SpeechSynthesisUtterance(speechText(items[n]!, n + 1))
      u.lang = 'it-IT'
      if (voice) u.voice = voice
      u.rate = rate
      u.onend = () => next(n + 1)
      u.onerror = () => setSpeaking(null)
      speechSynthesis.speak(u)
    }
    next(start)
  }

  const toggleMark = async (i: StudyItem) => {
    const now = !(marks[i.questionId] ?? i.marked)
    setMarks((m) => ({ ...m, [i.questionId]: now }))
    try {
      await call('questionSetMarked', i.questionId, now)
    } catch (e) {
      setMarks((m) => ({ ...m, [i.questionId]: !now }))
      toast(errorMessage(e), 'error')
    }
  }

  const startQuiz = async () => {
    try {
      const v = await call('quizCreate', { kind: 'practice', paniereIds, source, keyword, count: Math.min(200, Math.max(1, items.length)) })
      nav({ page: 'quiz-session', id: v.session.id })
    } catch (e) {
      toast(errorMessage(e), 'error')
    }
  }

  return (
    <>
      <PageHeader
        title="Lettura"
        subtitle="Leggi, ascolta o stampa le domande con la risposta esatta indicata dalla fonte."
        icon="bookCheck"
        tone="teal"
        help="quiz"
        actions={
          <>
            <button className="btn" disabled={items.length === 0} onClick={() => window.print()}>
              <Icon name="download" />
              Stampa o salva PDF
            </button>
            <button className="btn btn-primary" disabled={items.length === 0} onClick={() => void startQuiz()}>
              <Icon name="play" />
              Quiz su queste domande
            </button>
          </>
        }
      />

      <LoadState state={progress}>
        {(p) =>
          p.eligible === 0 ? (
            <EmptyState icon="bookCheck" title="Nessuna domanda con risposta" text="La lettura mostra le domande che hanno la risposta indicata dalla fonte." />
          ) : (
            <>
              <div className="toolbar study-toolbar no-print">
                <div className="field">
                  <label htmlFor="study-paniere">Paniere</label>
                  <select
                    id="study-paniere"
                    value={paniereIds[0] ?? ''}
                    onChange={(e) => setPaniereIds(e.target.value ? [e.target.value] : [])}
                  >
                    <option value="">Tutti i panieri</option>
                    {p.byPaniere.map((b) => (
                      <option key={b.paniereId} value={b.paniereId}>
                        {b.subjectName} › {b.paniereName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="study-source">Domande</label>
                  <select id="study-source" value={source} onChange={(e) => setSource(e.target.value as QuizSource)}>
                    {QUIZ_SOURCES.map((s) => (
                      <option key={s} value={s}>
                        {QUIZ_SOURCE_LABEL[s]}
                        {counts.data ? ` (${counts.data[s]})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field field-grow">
                  <label htmlFor="study-keyword">Parole chiave</label>
                  <input
                    id="study-keyword"
                    type="search"
                    placeholder="Cerca nel testo delle domande"
                    value={keywordInput}
                    onChange={(e) => setKeywordInput(e.target.value)}
                  />
                </div>
              </div>

              <div className="study-bar no-print">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={hideAnswers}
                    onChange={(e) => {
                      setHideAnswers(e.target.checked)
                      setShown(new Set())
                    }}
                  />{' '}
                  Nascondi le risposte (clicca per scoprirle)
                </label>
                {ttsAvailable ? (
                  <span className="study-tts">
                    {speaking === null ? (
                      <button className="btn btn-small" disabled={items.length === 0} onClick={() => speakFrom(0)}>
                        <Icon name="audio" size={15} />
                        Ascolta
                      </button>
                    ) : (
                      <button className="btn btn-small" onClick={stop}>
                        <Icon name="pause" size={15} />
                        Ferma ({speaking + 1}/{items.length})
                      </button>
                    )}
                    <label htmlFor="study-rate" className="muted small">
                      Velocità
                    </label>
                    <select id="study-rate" value={rate} onChange={(e) => setRate(Number(e.target.value))} disabled={speaking !== null}>
                      {RATES.map((r) => (
                        <option key={r} value={r}>
                          {r}×
                        </option>
                      ))}
                    </select>
                  </span>
                ) : (
                  <span className="muted small">La lettura ad alta voce non è disponibile su questo computer.</span>
                )}
              </div>

              <LoadState state={list}>
                {(r) =>
                  r.items.length === 0 ? (
                    <p className="muted">Nessuna domanda con questi filtri.</p>
                  ) : (
                    <>
                      <p className="muted small">
                        {plural(r.total, 'domanda', 'domande')}
                        {r.truncated && ' (mostrate le prime: restringi i filtri per vedere le altre)'}. Le risposte sono quelle indicate
                        dalla fonte, non verificate da QUESITA se non dove indicato.
                      </p>
                      <ol className="study-list">
                        {r.items.map((i, n) => {
                          const marked = marks[i.questionId] ?? i.marked
                          const hidden = hideAnswers && !shown.has(i.questionId)
                          return (
                            <li
                              key={i.questionId}
                              id={`study-${i.questionId}`}
                              className={`panel study-item${speaking === n ? ' study-speaking' : ''}`}
                            >
                              <div className="study-head">
                                <span className="muted small">
                                  {n + 1}. {i.paniereName}
                                  {i.lastOutcome && (
                                    <span className={`tag ${i.lastOutcome === 'correct' ? 'tag-ok' : 'tag-error'}`}>
                                      {i.lastOutcome === 'correct' ? 'Giusta l’ultima volta' : 'Sbagliata l’ultima volta'}
                                    </span>
                                  )}
                                  {['review', 'temp_error'].includes(i.verificationState) && (
                                    <span className="tag tag-warn">{STATE_LABEL[i.verificationState]}</span>
                                  )}
                                </span>
                                <span className="study-tools no-print">
                                  {ttsAvailable && (
                                    <button className="btn btn-small btn-icon" title="Ascolta da qui" aria-label="Ascolta da questa domanda" onClick={() => speakFrom(n)}>
                                      <Icon name="audio" size={16} />
                                    </button>
                                  )}
                                  <button
                                    className={`btn btn-small btn-icon${marked ? ' btn-on' : ''}`}
                                    title={marked ? 'Togli dalle preferite' : 'Aggiungi alle preferite'}
                                    aria-pressed={marked}
                                    aria-label="Preferita"
                                    onClick={() => void toggleMark(i)}
                                  >
                                    <Icon name={marked ? 'bookmarked' : 'bookmark'} size={16} />
                                  </button>
                                  <button className="btn btn-small btn-icon" title="Apri la domanda" aria-label="Apri la domanda" onClick={() => nav({ page: 'question', id: i.questionId })}>
                                    <Icon name="eye" size={16} />
                                  </button>
                                </span>
                              </div>
                              <p className="study-question prewrap">{i.text}</p>
                              {hidden ? (
                                <button className="btn btn-small no-print" onClick={() => setShown((s) => new Set(s).add(i.questionId))}>
                                  <Icon name="eye" size={15} />
                                  Mostra la risposta
                                </button>
                              ) : i.kind === 'multiple_choice' ? (
                                <ul className="study-options">
                                  {i.options.map((o) => (
                                    <li key={o.letter} className={o.correct ? 'study-right' : ''}>
                                      <span className="quiz-letter">{o.letter}</span>
                                      <span className="prewrap">{o.text}</span>
                                      {o.correct && <Icon name="ok" size={16} className="study-check" />}
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <div className="study-answer">
                                  <p className="muted small">Risposta indicata dalla fonte</p>
                                  <p className="prewrap">{i.referenceAnswer}</p>
                                </div>
                              )}
                            </li>
                          )
                        })}
                      </ol>
                    </>
                  )
                }
              </LoadState>
            </>
          )
        }
      </LoadState>
    </>
  )
}
