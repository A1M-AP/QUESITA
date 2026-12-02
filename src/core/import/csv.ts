/**
 * Importazione CSV: lettura (RFC 4180, separatore automatico) e conversione in domande
 * secondo la mappatura delle colonne scelta dall'utente.
 */
import { cleanText, letterIndex } from './normalize'
import type { CandidateOption, CsvRole, CsvState, ImportCandidate } from './types'

const DELIMITERS = [';', ',', '\t', '|']

/** Legge un CSV gestendo virgolette, a capo nelle celle e BOM. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i++
        } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** Sceglie il separatore che produce il numero di colonne più costante. */
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 30).join('\n')
  let best = ';'
  let bestScore = -1
  for (const d of DELIMITERS) {
    const rows = parseCsv(sample, d)
    if (rows.length === 0) continue
    const freq = new Map<number, number>()
    for (const r of rows) freq.set(r.length, (freq.get(r.length) ?? 0) + 1)
    const mode = [...freq].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0]
    if (mode < 2) continue
    const score = rows.filter((r) => r.length === mode).length * 10 + mode
    if (score > bestScore) {
      bestScore = score
      best = d
    }
  }
  return best
}

const HEADER_HINTS: Array<[RegExp, CsvRole]> = [
  [/^(domanda|quesito|question|testo( della)? domanda|testo)$/i, 'question'],
  [/^(opzione|scelta|alternativa|option|risposta)\s*[a-z0-9]\)?$|^(opzione|scelta|alternativa|option)$|^[a-z]\)?$/i, 'option'],
  [/^risposta$|risposta\s*(corretta|esatta|giusta)|corretta|soluzione|answer|correct|chiave/i, 'answer'],
  [/^(note|nota|spiegazione|commento|notes?)$/i, 'notes'],
  [/^(tipo|tipologia|type)$/i, 'kind']
]

function guessRole(header: string): CsvRole | null {
  const h = header.trim()
  for (const [re, role] of HEADER_HINTS) if (re.test(h)) return role
  return null
}

/** Analizza un CSV e propone una mappatura delle colonne. */
export function analyzeCsv(text: string): CsvState {
  const delimiter = detectDelimiter(text)
  const rows = parseCsv(text, delimiter)
  const width = Math.max(0, ...rows.map((r) => r.length))
  const first = rows[0] ?? []
  const headerRoles = first.map(guessRole)
  const hasHeader = headerRoles.filter(Boolean).length >= 1 && headerRoles.includes('question')
  const body = hasHeader ? rows.slice(1) : rows
  let roles: CsvRole[]
  if (hasHeader) {
    roles = Array.from({ length: width }, (_, i) => headerRoles[i] ?? 'ignore')
  } else {
    // Senza intestazione: 1ª colonna domanda; ultima colonna risposta se contiene lettere singole.
    const lastIsLetter =
      width >= 3 && body.length > 0 && body.every((r) => /^\s*\(?[a-zA-Z0-9]\)?\s*$/.test(r[width - 1] ?? ''))
    roles = Array.from({ length: width }, (_, i) =>
      i === 0 ? 'question' : lastIsLetter && i === width - 1 ? 'answer' : 'option'
    )
  }
  return {
    delimiter,
    hasHeader,
    headers: hasHeader ? first.map((h) => h.trim()) : Array.from({ length: width }, (_, i) => `Colonna ${i + 1}`),
    rows: body,
    roles
  }
}

let seq = 0
const newKey = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`

/** Converte le righe in domande secondo i ruoli delle colonne. */
export function csvToCandidates(state: CsvState): ImportCandidate[] {
  const col = (role: CsvRole) => state.roles.flatMap((r, i) => (r === role ? [i] : []))
  const qCol = col('question')[0]
  const optCols = col('option')
  const ansCol = col('answer')[0]
  const notesCol = col('notes')[0]
  const kindCol = col('kind')[0]
  if (qCol === undefined) return []

  return state.rows.map((row, r): ImportCandidate => {
    const cell = (i: number | undefined) => (i === undefined ? '' : (row[i] ?? '').trim())
    const options: CandidateOption[] = []
    for (const i of optCols) {
      let text = cell(i)
      if (!text) continue
      let marked = false
      if (/^[*✓✔]\s*/.test(text)) {
        marked = true
        text = text.replace(/^[*✓✔]\s*/, '')
      }
      options.push({ text: cleanText(text), isOriginalCorrect: marked })
    }
    const kindHint = cell(kindCol).toLowerCase()
    const kind = /apert|open/.test(kindHint) || options.length < 2 ? 'open' : 'multiple_choice'
    const c: ImportCandidate = {
      key: newKey(),
      include: true,
      kind,
      text: cleanText(cell(qCol)),
      options: kind === 'multiple_choice' ? options : [],
      originalAnswerText: '',
      notes: cell(notesCol),
      answerSource: options.some((o) => o.isOriginalCorrect) ? 'marked' : 'none',
      source: { line: r + 1 + (state.hasHeader ? 1 : 0) },
      confidence: 1,
      issues: [],
      duplicate: null,
      edited: false
    }
    const answer = cell(ansCol)
    if (answer) applyCsvAnswer(c, answer)
    if (kind === 'open' && options.length === 1 && !c.originalAnswerText) {
      c.issues.push({
        code: 'single_option',
        severity: 'warning',
        message: 'La riga contiene una sola opzione: è stata trattata come domanda aperta.'
      })
    }
    return c
  })
}

function applyCsvAnswer(c: ImportCandidate, answer: string): void {
  c.answerSource = 'csv_column'
  if (c.kind === 'open') {
    c.originalAnswerText = cleanText(answer)
    return
  }
  const indices: number[] = []
  for (const part of answer.split(/\s*[,;/]\s*/)) {
    const p = part.trim().replace(/^\(|\)$/g, '').replace(/\)$/, '')
    if (/^[a-zA-Z]$/.test(p)) indices.push(letterIndex(p))
    else if (/^\d{1,2}$/.test(p)) indices.push(Number(p) - 1)
    else {
      const match = c.options.findIndex((o) => o.text.toLowerCase() === cleanText(p).toLowerCase())
      if (match >= 0) indices.push(match)
      else {
        c.issues.push({
          code: 'answer_text_unmatched',
          severity: 'warning',
          message: `La risposta "${p.slice(0, 80)}" non corrisponde esattamente a nessuna opzione.`
        })
      }
    }
  }
  if (indices.length === 0) return
  const out = indices.filter((i) => i < 0 || i >= c.options.length)
  if (out.length) {
    c.issues.push({
      code: 'answer_out_of_range',
      severity: 'error',
      message: `La risposta "${answer}" non corrisponde a nessuna delle ${c.options.length} opzioni.`
    })
  }
  const marked = c.options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : []))
  if (marked.length && marked.sort().join() !== [...new Set(indices)].sort().join()) {
    c.issues.push({
      code: 'answer_conflict',
      severity: 'error',
      message: 'L’opzione marcata nella riga non coincide con la colonna della risposta. Scegli quella corretta.'
    })
  }
  c.options.forEach((o, i) => (o.isOriginalCorrect = indices.includes(i)))
}
