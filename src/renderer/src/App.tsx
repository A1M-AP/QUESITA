import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppSettings } from '../../core/settings'
import { call } from './api'
import { ToastProvider } from './components/ui'
import { NavContext, type Route } from './nav'
import { DashboardPage } from './pages/dashboard'
import { QuestionDetailPage, QuestionEditorPage, QuestionsPage } from './pages/questions'
import { SettingsPage } from './pages/settings'
import { ImportPage, ImportReviewPage } from './pages/import'
import { VerificationPage } from './pages/verification'
import { QuizHomePage, QuizSessionPage } from './pages/quiz'
import { CoursePage, CoursesPage, PanierePage, SubjectPage } from './pages/structure'

const NAV_ITEMS: Array<{ label: string; route: Route; match: Route['page'][] }> = [
  { label: 'Dashboard', route: { page: 'dashboard' }, match: ['dashboard'] },
  { label: 'Corsi', route: { page: 'courses' }, match: ['courses', 'course', 'subject', 'paniere', 'new-question'] },
  { label: 'Domande', route: { page: 'questions' }, match: ['questions', 'question', 'edit-question'] },
  { label: 'Quiz', route: { page: 'quiz' }, match: ['quiz', 'quiz-session'] },
  { label: 'Importa', route: { page: 'import' }, match: ['import', 'import-review'] },
  { label: 'Verifiche', route: { page: 'verification' }, match: ['verification'] },
  { label: 'Impostazioni', route: { page: 'settings' }, match: ['settings'] }
]

function applyTheme(theme: AppSettings['theme']) {
  if (theme === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', theme)
}

export function App() {
  const [route, setRoute] = useState<Route>({ page: 'dashboard' })
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    call('getSettings').then((s) => applyTheme(s.theme), () => {})
  }, [])

  const navigate = useCallback((r: Route) => {
    setRoute(r)
    // Porta il focus sul contenuto, utile con tastiera e lettori di schermo.
    requestAnimationFrame(() => {
      mainRef.current?.scrollTo(0, 0)
      mainRef.current?.focus()
    })
  }, [])

  return (
    <NavContext.Provider value={navigate}>
      <ToastProvider>
        <div className="layout">
          <nav className="sidebar" aria-label="Navigazione principale">
            <div className="brand">
              <span className="brand-name">QUESITA</span>
              <span className="brand-payoff">Preparati. Esercitati. Supera.</span>
            </div>
            <ul>
              {NAV_ITEMS.map((item) => {
                const active = item.match.includes(route.page)
                return (
                  <li key={item.label}>
                    <button
                      className={`nav-item${active ? ' nav-item-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => navigate(item.route)}
                    >
                      {item.label}
                    </button>
                  </li>
                )
              })}
            </ul>
            <p className="sidebar-footer">Dati salvati solo su questo computer</p>
          </nav>
          <main ref={mainRef} className="content" tabIndex={-1}>
            <Page route={route} />
          </main>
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
    case 'quiz-session':
      return <QuizSessionPage key={route.id} id={route.id} />
    case 'settings':
      return <SettingsPage onThemeChange={applyTheme} />
  }
}
