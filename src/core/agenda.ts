/**
 * Agenda: ripetizioni degli impegni e scambio con altri calendari nel formato iCalendar (.ics).
 * Le date sono giorni locali AAAA-MM-GG; i calcoli usano UTC per non risentire dell'ora legale.
 */
import { AGENDA_KINDS, type AgendaEvent, type AgendaKind, type Recurrence } from './model'

const DAY = 86_400_000
const toUtc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)))
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * DAY)

/** Giorno locale di oggi (AAAA-MM-GG). */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** Al massimo tante ripetizioni per impegno in una sola richiesta. */
const MAX_OCCURRENCES = 1_000

/** Giorni in cui cade un impegno tra `from` e `to` (compresi). */
export function occurrenceDates(
  e: Pick<AgendaEvent, 'date' | 'recurrence' | 'recurrenceUntil'>,
  from: string | null,
  to: string
): string[] {
  const lo = from ?? e.date
  if (e.recurrence === 'none') return e.date >= lo && e.date <= to ? [e.date] : []
  const end = e.recurrenceUntil && e.recurrenceUntil < to ? e.recurrenceUntil : to
  const out: string[] = []
  if (e.recurrence === 'monthly') {
    const y = Number(e.date.slice(0, 4))
    const m = Number(e.date.slice(5, 7)) - 1
    const day = Number(e.date.slice(8, 10))
    for (let i = 0; out.length < MAX_OCCURRENCES && i < 12 * 200; i++) {
      const t = Date.UTC(y, m + i, day)
      // Nei mesi senza quel giorno (es. il 31) la ripetizione salta.
      if (new Date(t).getUTCDate() !== day) continue
      const d = fromUtc(t)
      if (d > end) break
      if (d >= lo) out.push(d)
    }
    return out
  }
  const step = e.recurrence === 'daily' ? 1 : e.recurrence === 'weekly' ? 7 : 14
  // Salta direttamente al primo giorno utile della serie.
  let k = lo > e.date ? Math.ceil((toUtc(lo) - toUtc(e.date)) / DAY / step) : 0
  for (; out.length < MAX_OCCURRENCES; k++) {
    const d = addDays(e.date, k * step)
    if (d > end) break
    out.push(d)
  }
  return out
}

/** Espande le serie: una voce per ogni giorno, con `date` uguale al giorno della ripetizione. */
export function expandAgenda(events: AgendaEvent[], from: string | null, to: string): AgendaEvent[] {
  const out: AgendaEvent[] = []
  for (const e of events) for (const d of occurrenceDates(e, from, to)) out.push({ ...e, date: d })
  return out.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(a.startTime !== null) - Number(b.startTime !== null) ||
      (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
      a.title.localeCompare(b.title, 'it', { sensitivity: 'base' })
  )
}

// ----- iCalendar ---------------------------------------------------------------

const RRULE: Record<Exclude<Recurrence, 'none'>, string> = {
  daily: 'FREQ=DAILY',
  weekly: 'FREQ=WEEKLY',
  biweekly: 'FREQ=WEEKLY;INTERVAL=2',
  monthly: 'FREQ=MONTHLY'
}

const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Righe lunghe spezzate a 75 caratteri come chiede il formato. */
function fold(line: string): string {
  const out: string[] = []
  let rest = line
  while (rest.length > 74) {
    out.push(rest.slice(0, 74))
    rest = ` ${rest.slice(74)}`
  }
  out.push(rest)
  return out.join('\r\n')
}

const compactDate = (d: string) => d.replace(/-/g, '')
const compactTime = (t: string) => `${t.replace(':', '')}00`

export interface IcsExtra {
  /** Esami da includere come eventi di un giorno intero. */
  exams?: Array<{ id: string; name: string; date: string; subjectName: string; notes?: string }>
}

/**
 * Calendario .ics con gli impegni (le ripetizioni come regola) e, se richiesto, gli esami.
 * Gli orari sono "fluttuanti" (ora locale), come li ha inseriti l'utente.
 */
export function toIcs(events: AgendaEvent[], extra: IcsExtra = {}, now = new Date()): string {
  const stamp = `${now.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QUESITA//Agenda//IT', 'CALSCALE:GREGORIAN']
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.id}@quesita`, `DTSTAMP:${stamp}`)
    if (e.startTime) {
      lines.push(`DTSTART:${compactDate(e.date)}T${compactTime(e.startTime)}`)
      if (e.endTime) lines.push(`DTEND:${compactDate(e.date)}T${compactTime(e.endTime)}`)
    } else {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(e.date)}`, `DTEND;VALUE=DATE:${compactDate(addDays(e.date, 1))}`)
    }
    if (e.recurrence !== 'none') {
      lines.push(`RRULE:${RRULE[e.recurrence]}${e.recurrenceUntil ? `;UNTIL=${compactDate(e.recurrenceUntil)}${e.startTime ? 'T235959' : ''}` : ''}`)
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`, `CATEGORIES:${e.kind.toUpperCase()}`)
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`)
    if (e.notes) lines.push(`DESCRIPTION:${escapeText(e.notes)}`)
    if (e.reminderMinutes !== null) {
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:-PT${e.reminderMinutes}M`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  for (const x of extra.exams ?? []) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:exam-${x.id}@quesita`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(x.date)}`,
      `DTEND;VALUE=DATE:${compactDate(addDays(x.date, 1))}`,
      `SUMMARY:${escapeText(`Esame: ${x.name}`)}`,
      'CATEGORIES:ESAME'
    )
    const desc = [x.subjectName, x.notes ?? ''].filter(Boolean).join('\n')
    if (desc) lines.push(`DESCRIPTION:${escapeText(desc)}`)
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return `${lines.map(fold).join('\r\n')}\r\n`
}

/** Impegno letto da un file .ics, pronto per essere salvato. */
export interface IcsEvent {
  title: string
  kind: AgendaKind
  date: string
  startTime: string | null
  endTime: string | null
  location: string
  notes: string
  recurrence: Recurrence
  recurrenceUntil: string | null
  reminderMinutes: number | null
}

const unescapeText = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1')

/** Data e ora locali (AAAA-MM-GG, HH:MM) di un valore DTSTART/DTEND. */
function parseIcsDate(value: string, params: string): { date: string; time: string | null } | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h, mi, , z] = m
  if (!h || /VALUE=DATE(?!-)/i.test(params)) return { date: `${y}-${mo}-${d}`, time: null }
  if (z) {
    // Orario in UTC: si converte nell'ora locale del computer.
    const t = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)))
    const p = (n: number) => String(n).padStart(2, '0')
    return { date: localToday(t), time: `${p(t.getHours())}:${p(t.getMinutes())}` }
  }
  // Orario locale o con fuso indicato (TZID): si usa così com'è.
  return { date: `${y}-${mo}-${d}`, time: `${h}:${mi}` }
}

function guessKind(summary: string, categories: string): AgendaKind {
  const c = categories.toLowerCase()
  for (const k of AGENDA_KINDS) if (c.split(',').includes(k)) return k
  const s = `${summary} ${c}`.toLowerCase()
  if (/webinar|live|diretta|meet|teams|zoom/.test(s)) return 'webinar'
  if (/lezione|lesson|corso/.test(s)) return 'lezione'
  if (/scadenza|consegna|deadline/.test(s)) return 'scadenza'
  if (/studio|ripasso/.test(s)) return 'studio'
  return 'appuntamento'
}

export interface IcsParseResult {
  events: IcsEvent[]
  /** Eventi letti ma non importabili (regole di ripetizione non supportate, date mancanti…). */
  skipped: number
}

/** Legge gli eventi di un file .ics. Il contenuto è un dato esterno: si prendono solo i campi noti, con limiti di lunghezza. */
export function parseIcs(text: string, maxEvents = 2_000): IcsParseResult {
  const raw = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const events: IcsEvent[] = []
  let skipped = 0
  let cur: Record<string, { value: string; params: string }> | null = null
  let depth = 0
  let alarmMinutes: number | null = null
  for (const line of raw) {
    const upper = line.toUpperCase()
    if (upper === 'BEGIN:VEVENT') {
      cur = {}
      depth = 0
      alarmMinutes = null
      continue
    }
    if (!cur) continue
    if (upper.startsWith('BEGIN:')) {
      depth++
      continue
    }
    if (upper.startsWith('END:') && upper !== 'END:VEVENT') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (upper === 'END:VEVENT') {
      const ev = toEvent(cur, alarmMinutes)
      if (ev && events.length < maxEvents) events.push(ev)
      else skipped++
      cur = null
      continue
    }
    const colon = line.indexOf(':')
    if (colon < 0) continue
    const head = line.slice(0, colon)
    const value = line.slice(colon + 1)
    const [nameRaw, ...params] = head.split(';')
    const name = nameRaw!.toUpperCase()
    if (depth > 0) {
      // Dentro un promemoria (VALARM): si legge solo l'anticipo, es. TRIGGER:-PT15M o -P1D.
      if (name === 'TRIGGER' && alarmMinutes === null) {
        const t = /^-P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(value.trim())
        if (t) alarmMinutes = Math.min(10_080, Number(t[1] ?? 0) * 10_080 + Number(t[2] ?? 0) * 1_440 + Number(t[3] ?? 0) * 60 + Number(t[4] ?? 0))
      }
      continue
    }
    if (!cur[name]) cur[name] = { value, params: params.join(';') }
  }
  return { events, skipped }
}

function toEvent(f: Record<string, { value: string; params: string }>, alarm: number | null): IcsEvent | null {
  const start = f.DTSTART ? parseIcsDate(f.DTSTART.value, f.DTSTART.params) : null
  if (!start) return null
  const end = f.DTEND ? parseIcsDate(f.DTEND.value, f.DTEND.params) : null
  const title = unescapeText(f.SUMMARY?.value ?? '').trim().slice(0, 200) || 'Impegno'
  let recurrence: Recurrence = 'none'
  let until: string | null = null
  if (f.RRULE) {
    const rule = Object.fromEntries(
      f.RRULE.value.split(';').map((p) => {
        const [k, v] = p.split('=')
        return [(k ?? '').toUpperCase(), (v ?? '').toUpperCase()]
      })
    )
    const interval = Number(rule.INTERVAL || '1')
    if (rule.COUNT || rule.BYSETPOS) return null
    if (rule.FREQ === 'DAILY' && interval === 1) recurrence = 'daily'
    else if (rule.FREQ === 'WEEKLY' && interval === 1 && (!rule.BYDAY || !rule.BYDAY.includes(','))) recurrence = 'weekly'
    else if (rule.FREQ === 'WEEKLY' && interval === 2 && (!rule.BYDAY || !rule.BYDAY.includes(','))) recurrence = 'biweekly'
    else if (rule.FREQ === 'MONTHLY' && interval === 1 && !rule.BYDAY) recurrence = 'monthly'
    else return null
    if (rule.UNTIL) until = parseIcsDate(rule.UNTIL, '')?.date ?? null
  }
  const sameDayEnd = start.time && end?.time && end.date === start.date && end.time > start.time ? end.time : null
  return {
    title,
    kind: guessKind(title, f.CATEGORIES?.value ?? ''),
    date: start.date,
    startTime: start.time,
    endTime: sameDayEnd,
    location: unescapeText(f.LOCATION?.value ?? '').trim().slice(0, 1_000),
    notes: unescapeText(f.DESCRIPTION?.value ?? '').trim().slice(0, 2_000),
    recurrence,
    recurrenceUntil: until && until >= start.date ? until : null,
    reminderMinutes: alarm
  }
}

/**
 * Promemoria da mostrare ora: impegni (anche di giorni successivi) il cui momento di avviso
 * cade negli ultimi `windowMinutes` minuti e che non sono ancora iniziati.
 * Gli impegni senza orario si considerano alle 9:00.
 */
export function dueEventReminders(events: AgendaEvent[], now: Date, windowMinutes = 10): AgendaEvent[] {
  return events.filter((e) => {
    if (e.reminderMinutes === null) return false
    const [h, m] = (e.startTime ?? '09:00').split(':').map(Number)
    const start = new Date(Number(e.date.slice(0, 4)), Number(e.date.slice(5, 7)) - 1, Number(e.date.slice(8, 10)), h, m).getTime()
    const at = start - e.reminderMinutes * 60_000
    const t = now.getTime()
    return t >= at && t <= at + windowMinutes * 60_000 && t <= start + 60_000
  })
}
