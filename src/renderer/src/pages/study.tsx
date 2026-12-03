/**
 * Lettura: tutte le domande con la risposta esatta indicata dalla fonte, da leggere, ascoltare o stampare.
 * Non crea sessioni e non cambia i progressi; le preferite si possono segnare da qui.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { QUIZ_SOURCE_LABEL, QUIZ_SOURCES, type QuizSource, type StudyItem } from '../../../core/quiz/types'
import { STATE_LABEL } from '../../../core/verification/types'
import { call, errorMessage } from '../api'
import { PersonalNote } from '../components/note'
import { Icon } from '../components/icons'
import { EmptyState, LoadState, PageHeader, plural, useLoad, useToast } from '../components/ui'
import { useNav } from '../nav'

const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2]

/** Testo letto ad alta voce: domanda e risposta esatta. */
function speechText(i: StudyItem, n: number, lang = 'it-IT'): string {
  const [q, a] = WORDS[lang.slice(0, 2)] ?? WORDS.it!
  const answer =
    i.kind === 'multiple_choice'
      ? i.options
          .filter((o) => o.correct)
          .map((o) => `${o.letter}: ${o.text}`)
          .join('. ')
      : i.referenceAnswer
  return `${q} ${n}. ${i.text}. ${a}: ${answer}.`
}

/** Lingue proposte per la lettura ad alta voce (si usano le voci installate in Windows). */
const LANGUAGES: Array<[string, string]> = [
  ['it-IT', 'Italiano'],
  ['en-US', 'Inglese (USA)'],
  ['en-GB', 'Inglese (Regno Unito)'],
  ['fr-FR', 'Francese'],
  ['de-DE', 'Tedesco'],
  ['es-ES', 'Spagnolo'],
  ['pt-PT', 'Portoghese'],
  ['ro-RO', 'Rumeno']
]
const PREF_KEY = 'quesita.tts'

function loadPrefs(): { lang: string; voice: string; rate: number } {
  try {
    const v = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as { lang?: unknown; voice?: unknown; rate?: unknown }
    return {
      lang: typeof v.lang === 'string' ? v.lang : 'it-IT',
      voice: typeof v.voice === 'string' ? v.voice : '',
      rate: typeof v.rate === 'number' && RATES.includes(v.rate) ? v.rate : 1
    }
  } catch {
    return { lang: 'it-IT', voice: '', rate: 1 }
  }
}

function savePrefs(p: { lang: string; voice: string; rate: number }): void {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p))
  } catch {
    // Preferenza solo di comodità: se non si salva si usa quella predefinita.
  }
}

/** Voci installate per la lingua scelta (prima quelle esattamente della lingua, poi della stessa famiglia). */
function voicesFor(lang: string, all: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const l = lang.toLowerCase()
  const base = l.slice(0, 2)
  const exact = all.filter((v) => v.lang.toLowerCase().replace('_', '-') === l)
  const family = all.filter((v) => v.lang.toLowerCase().startsWith(base) && !exact.includes(v))
  return [...exact, ...family]
}

function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => (typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices()))
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return
    const update = () => setVoices(speechSynthesis.getVoices())
    update()
    speechSynthesis.addEventListener('voiceschanged', update)
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return voices
}

/** Parole introduttive nella lingua della voce, così la lettura non mescola le lingue. */
const WORDS: Record<string, [string, string]> = {
  it: ['Domanda', 'Risposta'],
  en: ['Question', 'Answer'],
  fr: ['Question', 'Réponse'],
  de: ['Frage', 'Antwort'],
  es: ['Pregunta', 'Respuesta'],
  pt: ['Pergunta', 'Resposta'],
  ro: ['Întrebarea', 'Răspuns']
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
  const [prefs, setPrefs] = useState(loadPrefs)
  const rate = prefs.rate
  const setPref = (patch: Partial<typeof prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch }
      savePrefs(next)
      return next
    })
  const voices = useVoices()
  const langVoices = useMemo(() => voicesFor(prefs.lang, voices), [prefs.lang, voices])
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
    const voice = langVoices.find((v) => v.voiceURI === prefs.voice) ?? langVoices[0] ?? null
    const next = (n: number) => {
      if (stopRef.current || n >= items.length) {
        setSpeaking(null)
        return
      }
      setSpeaking(n)
      document.getElementById(`study-${items[n]!.questionId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      const u = new SpeechSynthesisUtterance(speechText(items[n]!, n + 1, prefs.lang))
      u.lang = prefs.lang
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
                    <label htmlFor="study-lang" className="muted small">
                      Lingua
                    </label>
                    <select
                      id="study-lang"
                      value={prefs.lang}
                      onChange={(e) => setPref({ lang: e.target.value, voice: '' })}
                      disabled={speaking !== null}
                    >
                      {LANGUAGES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                    {langVoices.length > 1 && (
                      <>
                        <label htmlFor="study-voice" className="sr-only">
                          Voce
                        </label>
                        <select id="study-voice" value={prefs.voice} onChange={(e) => setPref({ voice: e.target.value })} disabled={speaking !== null}>
                          <option value="">Voce predefinita</option>
                          {langVoices.map((v) => (
                            <option key={v.voiceURI} value={v.voiceURI}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    <label htmlFor="study-rate" className="muted small">
                      Velocità
                    </label>
                    <select id="study-rate" value={rate} onChange={(e) => setPref({ rate: Number(e.target.value) })} disabled={speaking !== null}>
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
              {ttsAvailable && voices.length > 0 && langVoices.length === 0 && (
                <p className="banner banner-info small no-print">
                  Nessuna voce installata per questa lingua: Windows userà la voce predefinita, con pronuncia non corretta. Aggiungi la voce
                  da Impostazioni di Windows › Ora e lingua › Voce › Aggiungi voci, poi riavvia QUESITA.{' '}
                  <button type="button" className="link small" onClick={() => void call('openSpeechSettings')}>
                    <Icon name="volume" size={13} /> Apri le impostazioni Voce di Windows
                  </button>
                </p>
              )}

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
                              {!hidden && (
                                <div className="no-print-empty">
                                  <PersonalNote questionId={i.questionId} initial={i.note} compact />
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
