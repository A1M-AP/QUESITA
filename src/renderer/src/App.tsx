import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../core/settings'
import { call } from './api'
import { ToastProvider } from './components/ui'
import { BrandMark, Icon, type IconName } from './components/icons'
import { GuidePage } from './pages/guide'
import { NavContext, type Route } from './nav'
import { DashboardPage } from './pages/dashboard'
import { QuestionDetailPage, QuestionEditorPage, QuestionsPage } from './pages/questions'
import { SettingsPage } from './pages/settings'
import { ImportPage, ImportReviewPage } from './pages/import'
import { VerificationPage } from './pages/verification'
import { QuizHomePage, QuizSessionPage } from './pages/quiz'
import { StudyPage } from './pages/study'
import { CoursePage, CoursesPage, PanierePage, SubjectPage } from './pages/structure'
import { PanieriPage } from './pages/panieri'
import { CalendarPage, ExamsPage } from './pages/exams'
import { ReviewPage } from './pages/review'
import { StatsPage } from './pages/stats'
import { CommandPalette, type Command } from './components/palette'
import { StudyTimer } from './components/timer'

interface NavItem {
  label: string
  icon: IconName
  route: Route
  match: Route['page'][]
  kbd?: string
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Studio',
    items: [
      { label: 'Dashboard', icon: 'dashboard', route: { page: 'dashboard' }, match: ['dashboard'] },
      { label: 'Quiz e ripasso', icon: 'quiz', route: { page: 'quiz' }, match: ['quiz', 'quiz-session'] },
      { label: 'Lettura', icon: 'bookCheck', route: { page: 'study' }, match: ['study'] },
      { label: 'Statistiche', icon: 'chart', route: { page: 'stats' }, match: ['stats'] }
    ]
  },
  {
    label: 'Agenda',
    items: [
      { label: 'Calendario', icon: 'calendar', route: { page: 'calendar' }, match: ['calendar'] },
      { label: 'Esami', icon: 'exam', route: { page: 'exams' }, match: ['exams'] }
    ]
  },
  {
    label: 'Contenuti',
    items: [
      { label: 'Corsi e materie', icon: 'course', route: { page: 'courses' }, match: ['courses', 'course', 'subject'] },
      { label: 'Panieri', icon: 'layers', route: { page: 'panieri' }, match: ['panieri', 'paniere', 'new-question'] },
      { label: 'Domande', icon: 'question', route: { page: 'questions' }, match: ['questions', 'question', 'edit-question'] },
      { label: 'Importa', icon: 'upload', route: { page: 'import' }, match: ['import', 'import-review'] }
    ]
  },
  {
    label: 'Controllo',
    items: [
      { label: 'Revisione', icon: 'review', route: { page: 'review' }, match: ['review'] },
      { label: 'Verifiche', icon: 'verify', route: { page: 'verification' }, match: ['verification'] }
    ]
  }
]

/** Comandi della ricerca rapida (Ctrl+K), oltre alle pagine del menu. */
const EXTRA_COMMANDS: Command[] = [
  {
    label: 'Ripasso di oggi in lettura',
    hint: 'Ripetizione spaziata',
    icon: 'repeat',
    keywords: 'ripassare spaziata',
    route: { page: 'study', source: 'due' }
  },
  {
    label: 'Flashcard',
    hint: 'Gira la carta e valutati',
    icon: 'flashcard',
    keywords: 'carte schede',
    route: { page: 'quiz', flashcards: true }
  },
  {
    label: 'Nuova simulazione d’esame',
    hint: 'Quiz e ripasso',
    icon: 'trophy',
    keywords: 'esame prova simulazione',
    route: { page: 'quiz' }
  },
  {
    label: 'Nuovo impegno o webinar',
    hint: 'Calendario',
    icon: 'calendarAdd',
    keywords: 'agenda evento webinar lezione',
    route: { page: 'calendar' }
  },
  { label: 'Importa domande', hint: 'PDF o CSV', icon: 'upload', keywords: 'file pdf csv', route: { page: 'import' } },
  {
    label: 'Copie di sicurezza',
    hint: 'Impostazioni',
    icon: 'backup',
    keywords: 'backup ripristino onedrive',
    route: { page: 'settings', section: 'backup' }
  },
  {
    label: 'Modelli AI: cartella e catalogo',
    hint: 'Impostazioni',
    icon: 'folder',
    keywords: 'gguf modelli aggiungere manualmente qwen',
    route: { page: 'settings', section: 'modelli' }
  },
  {
    label: 'Intelligenza artificiale',
    hint: 'Impostazioni',
    icon: 'ai',
    keywords: 'provider chiave cloud locale',
    route: { page: 'settings', section: 'ai' }
  },
  {
    label: 'Cartella dati',
    hint: 'Impostazioni',
    icon: 'disk',
    keywords: 'portatile dati percorso',
    route: { page: 'settings', section: 'dati' }
  },
  { label: 'Guida', hint: 'F1', icon: 'help', keywords: 'aiuto help', route: { page: 'guide' } },
  {
    label: 'Informazioni su QUESITA',
    hint: 'Impostazioni',
    icon: 'info',
    keywords: 'versione info about novità',
    route: { page: 'settings', section: 'info' }
  },
  { label: 'Impostazioni', icon: 'settings', keywords: 'opzioni tema voce promemoria', route: { page: 'settings' } }
]
const COMMANDS: Command[] = [
  ...NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ label: i.label, hint: g.label, icon: i.icon, route: i.route }))),
  ...EXTRA_COMMANDS
]

const GROUPS_KEY = 'quesita.navGroupsClosed'
function readClosedGroups(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

type Theme = AppSettings['theme']
let currentTheme: Theme = 'system'
const themeListeners = new Set<(t: Theme) => void>()

function applyTheme(theme: Theme) {
  currentTheme = theme
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
  for (const l of themeListeners) l(theme)
}

const prefersDark = () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
/** Il tema mostrato in questo momento è scuro (anche se segue il sistema). */
const looksDark = (t: Theme) => t === 'dark' || t === 'contrast' || (t === 'system' && prefersDark())

const THEME_LABEL: Record<Theme, string> = { system: 'come il sistema', light: 'chiaro', dark: 'scuro', contrast: 'alto contrasto' }

function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  useEffect(() => {
    themeListeners.add(setTheme)
    return () => void themeListeners.delete(setTheme)
  }, [])
  const dark = looksDark(theme)
  const next: Theme = dark ? 'light' : 'dark'
  return (
    <button
      className="nav-item theme-toggle"
      title={`Tema ${THEME_LABEL[theme]}: passa al tema ${THEME_LABEL[next]}`}
      aria-label={`Passa al tema ${THEME_LABEL[next]}`}
      onClick={() => {
        applyTheme(next)
        void call('updateSettings', { theme: next }).catch(() => {})
      }}
    >
      <span className={`theme-switch${dark ? ' theme-switch-dark' : ''}`} aria-hidden="true">
        <span className="theme-knob">
          <Icon name={dark ? 'moon' : 'sun'} size={13} />
        </span>
      </span>
      {!collapsed && <span className="nav-label">{dark ? 'Tema scuro' : 'Tema chiaro'}</span>}
    </button>
  )
}

const SIDEBAR_KEY = 'quesita.sidebarCollapsed'
function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1'
  } catch {
    return false
  }
}

const sameRoute = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b)

const NARROW_QUERY = '(max-width: 900px)'

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [history, setHistory] = useState<Route[]>([])
  const [collapsedPref, setCollapsed] = useState(readCollapsed)
  // Finestra stretta: il menu resta compatto (solo icone), altrimenti le scritte verrebbero tagliate.
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const collapsed = collapsedPref || narrow
  const [closedGroups, setClosedGroups] = useState<string[]>(readClosedGroups)
  const [palette, setPalette] = useState(false)
  const toggleGroup = (label: string) =>
    setClosedGroups((c) => {
      const next = c.includes(label) ? c.filter((x) => x !== label) : [...c, label]
      try {
        localStorage.setItem(GROUPS_KEY, JSON.stringify(next))
      } catch {
        // Solo una preferenza di comodità.
      }
      return next
    })
  const toggleSidebar = useCallback(
    () =>
      setCollapsed((c) => {
        try {
          localStorage.setItem(SIDEBAR_KEY, c ? '0' : '1')
        } catch {
          // Solo una preferenza di comodità.
        }
        return !c
      }),
    []
  )
  const mainRef = useRef<HTMLElement>(null)
  const routeRef = useRef(route)
  routeRef.current = route

  useEffect(() => {
    call('getSettings').then(
      (s) => applyTheme(s.theme),
      () => {}
    )
  }, [])

  const show = useCallback((r: Route) => {
    setRoute(r)
    // Porta il focus sul contenuto, utile con tastiera e lettori di schermo.
    requestAnimationFrame(() => {
      mainRef.current?.scrollTo(0, 0)
      mainRef.current?.focus()
    })
  }, [])

  const navigate = useCallback(
    (r: Route) => {
      const from = routeRef.current
      if (sameRoute(from, r)) return
      // Le sessioni di quiz concluse e le pagine di modifica non tornano nella cronologia due volte di fila.
      setHistory((h) => [...h.slice(-49), from])
      show(r)
    },
    [show]
  )

  const goBack = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h
      show(h[h.length - 1]!)
      return h.slice(0, -1)
    })
  }, [show])

  // Indietro con Alt+Freccia sinistra o con il tasto "indietro" del mouse.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        goBack()
      }
    }
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault()
        goBack()
      }
    }
    // File trascinati fuori da una zona apposita: non devono aprirsi nella finestra.
    const stop = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mouseup', onMouse)
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mouseup', onMouse)
      window.removeEventListener('dragover', stop)
      window.removeEventListener('drop', stop)
    }
  }, [goBack])

  // F1 apre la guida da qualunque pagina; Ctrl+B riduce o espande il menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        navigate({ page: 'guide' })
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        toggleSidebar()
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((p) => !p)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, toggleSidebar])

  return (
    <NavContext.Provider value={navigate}>
      <ToastProvider>
        <div className={`layout${collapsed ? ' layout-collapsed' : ''}`}>
          <nav className="sidebar" aria-label="Navigazione principale">
            <button
              className="brand"
              onClick={() => navigate({ page: 'dashboard' })}
              title="Vai alla dashboard"
              aria-label="QUESITA: vai alla dashboard"
            >
              <BrandMark size={collapsed ? 36 : 34} />
              {!collapsed && (
                <span className="brand-text">
                  <span className="brand-name">QUESITA</span>
                  <span className="brand-payoff">Preparati. Esercitati. Supera.</span>
                </span>
              )}
            </button>
            <div className="sidebar-scroll">
              {NAV_GROUPS.map((g) => {
                const active = g.items.some((i) => i.match.includes(route.page))
                // Un gruppo chiuso resta aperto se contiene la pagina attuale; con il menu ridotto si vedono sempre le icone.
                const closed = !collapsed && closedGroups.includes(g.label) && !active
                return (
                  <ul key={g.label} className="nav-group" aria-label={g.label}>
                    <li className="nav-group-label">
                      {collapsed ? (
                        <span className="nav-group-dot" aria-hidden="true" />
                      ) : (
                        <button
                          className="nav-group-btn"
                          aria-expanded={!closed}
                          onClick={() => toggleGroup(g.label)}
                          title={closed ? `Mostra ${g.label}` : `Nascondi ${g.label}`}
                        >
                          {g.label}
                          <Icon name={closed ? 'forward' : 'down'} size={13} />
                        </button>
                      )}
                    </li>
                    {!closed &&
                      g.items.map((item) => {
                        const on = item.match.includes(route.page)
                        return (
                          <li key={item.label}>
                            <button
                              className={`nav-item${on ? ' nav-item-active' : ''}`}
                              aria-current={on ? 'page' : undefined}
                              title={collapsed ? item.label : undefined}
                              aria-label={collapsed ? item.label : undefined}
                              onClick={() => navigate(item.route)}
                            >
                              <Icon name={item.icon} size={19} />
                              {!collapsed && <span className="nav-label">{item.label}</span>}
                              {!collapsed && item.kbd && <kbd className="nav-kbd">{item.kbd}</kbd>}
                            </button>
                          </li>
                        )
                      })}
                  </ul>
                )
              })}
            </div>
            <div className="sidebar-bottom">
              <div className={`sidebar-tools${collapsed ? ' sidebar-tools-col' : ''}`}>
                <ThemeToggle collapsed />
                <button
                  className={`nav-item nav-tool${route.page === 'guide' ? ' nav-item-active' : ''}`}
                  aria-current={route.page === 'guide' ? 'page' : undefined}
                  title="Guida (F1)"
                  aria-label="Guida"
                  onClick={() => navigate({ page: 'guide' })}
                >
                  <Icon name="help" size={19} />
                </button>
                <button
                  className={`nav-item nav-tool${route.page === 'settings' ? ' nav-item-active' : ''}`}
                  aria-current={route.page === 'settings' ? 'page' : undefined}
                  title="Impostazioni"
                  aria-label="Impostazioni"
                  onClick={() => navigate({ page: 'settings' })}
                >
                  <Icon name="settings" size={19} />
                </button>
              </div>
              {!collapsed && (
                <p className="sidebar-footer small">
                  <Icon name="shield" />
                  <span>Dati salvati solo su questo computer</span>
                </p>
              )}
            </div>
          </nav>
          <div className="main-col">
            <header className="topbar">
              <button
                className="btn btn-ghost btn-icon topbar-btn sidebar-collapse"
                onClick={toggleSidebar}
                aria-expanded={!collapsed}
                title={`${collapsed ? 'Espandi il menu' : 'Riduci il menu'} (Ctrl+B)`}
                aria-label={collapsed ? 'Espandi il menu' : 'Riduci il menu'}
              >
                <Icon name={collapsed ? 'expand' : 'collapse'} size={19} />
              </button>
              <button
                className="btn btn-ghost topbar-btn"
                disabled={history.length === 0}
                onClick={goBack}
                title="Torna alla pagina precedente (Alt+←)"
              >
                <Icon name="back" size={18} />
                Indietro
              </button>
              <span className="topbar-spacer" />
              <button
                className="btn btn-ghost topbar-btn topbar-search"
                onClick={() => setPalette(true)}
                title="Cerca in tutta l’app (Ctrl+K)"
              >
                <Icon name="search" size={17} />
                <span>Cerca…</span>
                <kbd>Ctrl K</kbd>
              </button>
              <StudyTimer />
            </header>
            <main ref={mainRef} className="content" tabIndex={-1}>
              <Page route={route} />
            </main>
          </div>
        </div>
        {palette && <CommandPalette commands={COMMANDS} onNavigate={navigate} onClose={() => setPalette(false)} />}
      </ToastProvider>
    </NavContext.Provider>
  )
}

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'dashboard':
      return <DashboardPage />
    case 'courses':
      return <CoursesPage />
    case 'course':
      return <CoursePage key={route.id} id={route.id} />
    case 'subject':
      return <SubjectPage key={route.id} id={route.id} />
    case 'paniere':
      return <PanierePage key={route.id} id={route.id} />
    case 'calendar':
      return <CalendarPage key={route.date ?? 'oggi'} date={route.date} />
    case 'exams':
      return <ExamsPage />
    case 'panieri':
      return <PanieriPage key={route.subjectId ?? 'all'} subjectId={route.subjectId} />
    case 'questions':
      return <QuestionsPage />
    case 'question':
      return <QuestionDetailPage key={route.id} id={route.id} />
    case 'edit-question':
      return <QuestionEditorPage key={`edit-${route.id}`} id={route.id} />
    case 'new-question':
      return <QuestionEditorPage key={`new-${route.paniereId}`} paniereId={route.paniereId} />
    case 'import':
      return <ImportPage key={route.paniereId ?? 'new'} paniereId={route.paniereId} />
    case 'import-review':
      return <ImportReviewPage key={route.batchId} batchId={route.batchId} />
    case 'verification':
      return <VerificationPage />
    case 'review':
      return <ReviewPage key={`${route.tab ?? ''}-${route.paniereId ?? ''}`} tab={route.tab} paniereId={route.paniereId} />
    case 'quiz':
      return <QuizHomePage key={route.flashcards ? 'fc' : 'q'} flashcards={route.flashcards} />
    case 'stats':
      return <StatsPage />
    case 'study':
      return <StudyPage key={`${route.paniereId ?? ''}-${route.source ?? ''}`} paniereId={route.paniereId} source={route.source} />
    case 'quiz-session':
      return <QuizSessionPage key={route.id} id={route.id} />
    case 'guide':
      return <GuidePage key={route.section ?? 'top'} section={route.section} />
    case 'settings':
      return <SettingsPage key={`${currentTheme}-${route.section ?? ''}`} onThemeChange={applyTheme} section={route.section} />
  }
}
