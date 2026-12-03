import { createContext, useContext } from 'react'

export type Route =
  | { page: 'dashboard' }
  | { page: 'courses' }
  | { page: 'course'; id: string }
  | { page: 'subject'; id: string }
  | { page: 'paniere'; id: string }
  | { page: 'panieri'; subjectId?: string }
  | { page: 'questions' }
  | { page: 'question'; id: string }
  | { page: 'edit-question'; id: string }
  | { page: 'new-question'; paniereId: string }
  | { page: 'import'; paniereId?: string }
  | { page: 'import-review'; batchId: string }
  | { page: 'verification' }
  | { page: 'quiz'; flashcards?: boolean }
  | { page: 'quiz-session'; id: string }
  | { page: 'study'; paniereId?: string; source?: 'all' | 'due' | 'wrong' | 'unseen' | 'marked' | 'review' }
  | { page: 'review'; tab?: 'review' | 'missing'; paniereId?: string }
  | { page: 'settings'; section?: string }
  | { page: 'stats' }
  | { page: 'calendar'; date?: string }
  | { page: 'exams' }
  | { page: 'guide'; section?: string }

export const NavContext = createContext<(r: Route) => void>(() => {})
export const useNav = () => useContext(NavContext)
