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
      { label: 'Lettura', icon: 'bookCheck', route: { page: 'study' }, match: ['study'] }
    ]
  },
  {
    label: 'Contenuti',
    items: [
      { label: 'Corsi e materie', icon: 'course', route: { page: 'courses' }, match: ['courses', 'course', 'subject'] },
      { label: 'Panieri', icon: 'layers', route: { page: 'panieri' }, match: ['panieri', 'paniere', 'new-question'] },
      { label: 'Domande', icon: 'question', route: { page: 'questions' }, match: ['questions', 'question', 'edit-question'] },
      { label: 'Importa', icon: 'upload', route: { page: 'import' }, match: ['import', 'import-review'] },
      { label: 'Verifiche', icon: 'verify', route: { page: 'verification' }, match: ['verification'] }
    ]
  },
  {
    label: 'Supporto',
    items: [
      { label: 'Guida', icon: 'help', route: { page: 'guide' }, match: ['guide'], kbd: 'F1' },
      { label: 'Impostazioni', icon: 'settings', route: { page: 'settings' }, match: ['settings'] }
    ]
  }
]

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

function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  useEffect(() => {
    themeListeners.add(setTheme)
    return () => void themeListeners.delete(setTheme)
  }, [])
  const dark = looksDark(theme)
  const next: Theme = dark ? 'light' : 'dark'
  return (
    <button
      className="btn btn-ghost btn-icon topbar-btn"
      title={`Tema ${THEME_LABEL[theme]}: passa al tema ${THEME_LABEL[next]}`}
      aria-label={`Passa al tema ${THEME_LABEL[next]}`}
      onClick={() => {
        applyTheme(next)
        void call('updateSettings', { theme: next }).catch(() => {})
      }}
    >
      <Icon name={dark ? 'sun' : 'moon'} size={18} />
    </button>
  )
}

const sameRoute = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b)

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const [history, setHistory] = useState<Route[]>([])
  const mainRef = useRef<HTMLElement>(null)
  const routeRef = useRef(route)
  routeRef.current = route

  useEffect(() => {
    call('getSettings').then((s) => applyTheme(s.theme), () => {})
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

  // F1 apre la guida da qualunque pagina.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        navigate({ page: 'guide' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate])

  return (
    <NavContext.Provider value={navigate}>
      <ToastProvider>
        <div className="layout">
          <nav className="sidebar" aria-label="Navigazione principale">
            <div className="brand">
              <BrandMark />
              <span className="brand-name">QUESITA</span>
              <span className="brand-payoff">Preparati. Esercitati. Supera.</span>
            </div>
            {NAV_GROUPS.map((g) => (
              <div key={g.label}>
                <ul className="nav-group" aria-label={g.label}>
                  <li className="nav-group-label" aria-hidden="true">
                    {g.label}
                  </li>
                  {g.items.map((item) => {
                    const active = item.match.includes(route.page)
                    return (
                      <li key={item.label}>
                        <button
                          className={`nav-item${active ? ' nav-item-active' : ''}`}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => navigate(item.route)}
                        >
                          <Icon name={item.icon} size={18} />
                          {item.label}
                          {item.kbd && <kbd className="nav-kbd">{item.kbd}</kbd>}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
            <div className="sidebar-spacer" />
            <p className="sidebar-footer small">
              <Icon name="shield" />
              <span>Dati salvati solo su questo computer</span>
            </p>
          </nav>
          <div className="main-col">
            <header className="topbar">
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
              <ThemeToggle />
            </header>
            <main ref={mainRef} className="content" tabIndex={-1}>
              <Page route={route} />
            </main>
          </div>
        </div>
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
    case 'quiz':
      return <QuizHomePage />
    case 'study':
      return <StudyPage key={`${route.paniereId ?? ''}-${route.source ?? ''}`} paniereId={route.paniereId} source={route.source} />
    case 'quiz-session':
      return <QuizSessionPage key={route.id} id={route.id} />
    case 'guide':
      return <GuidePage key={route.section ?? 'top'} section={route.section} />
    case 'settings':
      return <SettingsPage key={currentTheme} onThemeChange={applyTheme} />
  }
}
