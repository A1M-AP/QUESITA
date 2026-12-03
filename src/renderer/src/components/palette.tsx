/**
 * Ricerca globale e comandi rapidi (Ctrl+K): pagine, azioni e contenuti salvati
 * (domande, panieri, corsi, materie, lezioni, esami e impegni) in un'unica casella.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { SearchHit } from '../../../db/statsStore'
import { call } from '../api'
import type { Route } from '../nav'
import { Icon, type IconName } from './icons'

export interface Command {
  label: string
  hint?: string
  icon: IconName
  keywords?: string
  route?: Route
  run?: () => void
}

const HIT_INFO: Record<SearchHit['kind'], { label: string; icon: IconName }> = {
  question: { label: 'Domanda', icon: 'question' },
  paniere: { label: 'Paniere', icon: 'layers' },
  course: { label: 'Corso', icon: 'course' },
  subject: { label: 'Materia', icon: 'book' },
  lesson: { label: 'Lezione', icon: 'lesson' },
  exam: { label: 'Esame', icon: 'exam' },
  event: { label: 'Impegno', icon: 'calendar' }
}

function hitRoute(h: SearchHit): Route {
  switch (h.kind) {
    case 'question':
      return { page: 'question', id: h.id }
    case 'paniere':
      return { page: 'paniere', id: h.id }
    case 'course':
      return { page: 'course', id: h.id }
    case 'subject':
      return { page: 'subject', id: h.id }
    case 'lesson':
      // Le lezioni si aprono nella pagina della materia (la data contiene l'id della materia).
      return h.date ? { page: 'subject', id: h.date } : { page: 'courses' }
    case 'exam':
      return h.date ? { page: 'calendar', date: h.date } : { page: 'exams' }
    case 'event':
      return h.date ? { page: 'calendar', date: h.date } : { page: 'calendar' }
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

interface Row {
  key: string
  label: string
  detail: string
  icon: IconName
  group: string
  go: () => void
}

export function CommandPalette({ commands, onNavigate, onClose }: { commands: Command[]; onNavigate: (r: Route) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<SearchHit[]>([])
  const [active, setActive] = useState(0)
  const [searching, setSearching] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => input.current?.focus(), [])

  // Ricerca nei dati con un piccolo ritardo, per non interrogare il database a ogni tasto.
  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setHits([])
      return
    }
    let stale = false
    setSearching(true)
    const t = setTimeout(() => {
      call('globalSearch', term)
        .then((r) => !stale && setHits(r))
        .catch(() => !stale && setHits([]))
        .finally(() => !stale && setSearching(false))
    }, 160)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [q])

  const rows: Row[] = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean)
    const close = (fn: () => void) => () => {
      onClose()
      fn()
    }
    const cmd = commands
      .filter((c) => words.every((w) => norm(`${c.label} ${c.keywords ?? ''} ${c.hint ?? ''}`).includes(w)))
      .slice(0, words.length ? 8 : 12)
      .map((c, i) => ({
        key: `c${i}`,
        label: c.label,
        detail: c.hint ?? '',
        icon: c.icon,
        group: 'Pagine e azioni',
        go: close(() => (c.run ? c.run() : c.route && onNavigate(c.route)))
      }))
    const data = hits.map((h, i) => ({
      key: `h${i}`,
      label: h.title,
      detail: `${HIT_INFO[h.kind].label}${h.kind === 'lesson' ? '' : h.detail ? ` · ${h.detail}` : ''}${h.kind !== 'lesson' && h.date ? ` · ${new Date(`${h.date}T12:00:00`).toLocaleDateString('it-IT')}` : ''}`,
      icon: HIT_INFO[h.kind].icon,
      group: 'Nei tuoi dati',
      go: close(() => onNavigate(hitRoute(h)))
    }))
    return [...cmd, ...data]
  }, [q, hits, commands, onNavigate, onClose])

  useEffect(() => setActive(0), [q, hits.length])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(rows.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      rows[active]?.go()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  let lastGroup = ''
  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Cerca in QUESITA" onKeyDown={onKey}>
        <div className="palette-input">
          <Icon name="search" size={18} />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cerca domande, panieri, materie, esami, impegni o una pagina…"
            aria-label="Cerca"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={rows[active] ? `pal-${rows[active]!.key}` : undefined}
            maxLength={120}
          />
          {searching && <Icon name="loading" className="spin" />}
          <kbd>Esc</kbd>
        </div>
        <ul id="palette-list" ref={list} className="palette-list" role="listbox" aria-label="Risultati">
          {rows.length === 0 && (
            <li className="palette-empty muted">{q.trim().length < 2 ? 'Scrivi almeno due lettere.' : searching ? 'Ricerca…' : 'Nessun risultato.'}</li>
          )}
          {rows.map((r, i) => {
            const head = r.group !== lastGroup ? r.group : null
            lastGroup = r.group
            return (
              <li key={r.key} role="presentation">
                {head && (
                  <p className="palette-group" aria-hidden="true">
                    {head}
                  </p>
                )}
                <button
                  id={`pal-${r.key}`}
                  role="option"
                  aria-selected={i === active}
                  className={`palette-item${i === active ? ' active' : ''}`}
                  onMouseMove={() => setActive(i)}
                  onClick={r.go}
                  tabIndex={-1}
                >
                  <Icon name={r.icon} size={17} />
                  <span className="min0">
                    <span className="palette-label truncate">{r.label}</span>
                    {r.detail && <span className="palette-detail truncate">{r.detail}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="palette-foot muted small">
          <kbd>↑</kbd> <kbd>↓</kbd> per scegliere · <kbd>Invio</kbd> per aprire · <kbd>Ctrl</kbd>+<kbd>K</kbd> da qualunque pagina
        </p>
      </div>
    </div>
  )
}
