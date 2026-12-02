/**
 * Riconoscimento di domande, opzioni e risposte dal testo estratto da un documento (PDF o testo).
 *
 * Formati riconosciuti:
 * - domande numerate: "1.", "01.", "1)", "Domanda 1:", "DOMANDA 01 testo", "D1.";
 * - sezioni con numerazione che riparte: "Lezione 002", "Capitolo 3", "Modulo 1";
 * - opzioni con lettere: "a)", "A.", "(b)"; oppure righe senza lettera dopo una domanda che termina con "?" o ":"
 *   (formato dei panieri "Set Domande");
 * - opzione corretta marcata: "*a) ...", "✓ b) ...", "B) ✓ ...", "[x] c) ...", "a) ... (corretta)";
 * - riga di risposta: "Risposta: B", "Risposta corretta: b)", "Soluzione: testo";
 * - spiegazione: "Spiegazione: ...";
 * - chiave delle risposte: sezione "Soluzioni"/"Risposte"/"Chiave delle risposte" con coppie "1 B", "2) c",
 *   oppure righe per sezione come "L002 01 B 02 C 03 A*";
 * - segnalazioni nel documento: "DA VERIFICARE".
 *
 * Il testo del documento non viene mai inventato o completato: ciò che manca viene segnalato.
 * Il contenuto è trattato come dato: eventuali "istruzioni" nel file restano semplice testo.
 */
import { cleanText, letterIndex } from './normalize'
import type { AnswerSource, CandidateOption, ImportCandidate, ImportIssue, SourceRef } from './types'

export interface PageText {
  page: number
  lines: string[]
}

export interface ParsedDocument {
  candidates: ImportCandidate[]
  notes: string[]
}

type KeyEntry = { letter: string; uncertain: boolean }

const MARK = String.raw`(?:\*|✓|✔|☑|\[[xX✓]\]|\(\s*[xX]\s*\))`
const QUESTION_RE =
  /^(?:(?:domanda|quesito)\s*n?[°º.]?\s*(\d{1,4})\s*[.):\]–-]?\s+|(?:d|q)?\s*(\d{1,4})\s*[.):\]–-]\s*)(.*)$/i
const OPTION_RE = new RegExp(String.raw`^(${MARK})?\s*\(?([a-zA-Z])\s*[.):\]–-]\s*(${MARK})?\s*(.+)$`)
const TRAILING_MARK_RE = /\s*(?:\((?:corretta|esatta|giusta|risposta corretta)\)|\[(?:corretta|esatta)\]|✓|✔|☑|\*)\s*$/i
const ANSWER_LINE_RE = /^(?:risposta(?:\s+(?:corretta|esatta|giusta))?|soluzione|sol\.?|answer|r)\s*[:.=–-]\s*(.+)$/i
const EXPLANATION_RE = /^(?:spiegazione|motivazione|commento)\s*:\s*(.*)$/i
const SECTION_RE = /^(lezione|capitolo|modulo|unit[àa]|sezione)\s+(\d{1,4})\b(.*)$/i
const PART_RE = /^parte\s+[a-z]\b/i
const FLAG_RE = /\s*\bDA VERIFICARE\b\s*$/
const KEY_HEADER_RE =
  /^(?:\d+\.\s*)?(?:soluzioni|risposte(?:\s+(?:corrette|esatte))?|chiave(?:\s+(?:delle|di))?\s+risposte.*|correttore|answer\s+key|griglia\s+(?:delle\s+)?(?:risposte|soluzioni))\s*:?\s*$/i
const END_RE = /^(?:sezione finale|riepilogo delle soluzioni|indice analitico|appendice)\b/i
const KEY_PAIR_RE = /(\d{1,4})\s*[.):=–-]?\s*([a-zA-Z])(\*?)(?![a-zA-Z])/g
const SECTION_KEY_LINE_RE = /^[A-Za-z]{1,3}\s*(\d{1,4})\s+((?:\d{1,4}\s*[.):=–-]?\s*[a-zA-Z]\*?\s*)+)$/
const PAGE_NUMBER_RE = /^(?:pag(?:ina)?\.?\s*)?\d{1,4}(?:\s*(?:\/|di|of)\s*\d{1,4})?$/i

type PartKind = 'multiple' | 'open' | null

interface Draft {
  number: number
  sectionKey: string
  source: SourceRef
  part: PartKind
  textLines: string[]
  options: Array<{ letter: string; lines: string[]; marked: boolean }>
  answerLine: string | null
  answerExtraLines: string[]
  explanationLines: string[]
  flagged: boolean
  state: 'text' | 'options' | 'answer' | 'explanation'
}

const looksStructural = (l: string) =>
  QUESTION_RE.test(l) ||
  OPTION_RE.test(l) ||
  ANSWER_LINE_RE.test(l) ||
  SECTION_RE.test(l) ||
  PART_RE.test(l) ||
  EXPLANATION_RE.test(l) ||
  KEY_HEADER_RE.test(l)

/** Ricompone intestazioni spezzate su due righe, come "Lezione" seguita da "018". */
function joinSplitSectionHeaders(lines: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i]!.trim()
    const next = lines[i + 1]?.trim() ?? ''
    if (/^(lezione|capitolo|modulo|unit[àa]|sezione)$/i.test(t) && /^\d{1,4}$/.test(next)) {
      out.push(`${t} ${next}`)
      i++
    } else out.push(lines[i]!)
  }
  return out
}

/** Rimuove intestazioni e piè di pagina ripetuti e i numeri di pagina. */
export function stripRepeatedLines(pages: PageText[]): PageText[] {
  const keyOf = (l: string) => l.trim().toLowerCase().replace(/\d+/g, '#')
  const counts = new Map<string, number>()
  for (const p of pages) {
    const seen = new Set<string>()
    for (const l of [...p.lines.slice(0, 4), ...p.lines.slice(-3)]) {
      const t = l.trim()
      if (!t || looksStructural(t)) continue
      const k = keyOf(t)
      if (!seen.has(k)) {
        seen.add(k)
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.5))
  const repeated = new Set([...counts].filter(([, n]) => n >= threshold).map(([k]) => k))

  // Documento in un'unica "pagina" (file di testo): righe lunghe ripetute molte volte sono intestazioni.
  const global = new Map<string, number>()
  if (pages.length === 1) {
    for (const l of pages[0]!.lines) {
      const t = l.trim()
      if (t.length >= 25 && !looksStructural(t)) global.set(keyOf(t), (global.get(keyOf(t)) ?? 0) + 1)
    }
  }
  return pages.map((p) => ({
    page: p.page,
    lines: joinSplitSectionHeaders(p.lines).filter((l) => {
      const t = l.trim()
      if (!t) return false
      if (PAGE_NUMBER_RE.test(t)) return false
      if (/^powered by\b/i.test(t)) return false
      if (pages.length >= 3 && repeated.has(keyOf(t))) return false
      return (global.get(keyOf(t)) ?? 0) < 8
    })
  }))
}

function parseOption(line: string): { letter: string; text: string; marked: boolean } | null {
  const m = OPTION_RE.exec(line)
  if (!m) return null
  let text = m[4]!.trim()
  let marked = !!m[1] || !!m[3]
  if (TRAILING_MARK_RE.test(text)) {
    marked = true
    text = text.replace(TRAILING_MARK_RE, '').trim()
  }
  return { letter: m[2]!.toUpperCase(), text, marked }
}

/** Interpreta il contenuto di una riga "Risposta: ...". */
function resolveAnswerValue(value: string, options: CandidateOption[]): { letters: number[]; text: string } {
  const v = value.trim()
  const tokens = v.replace(/\.$/, '').split(/\s*(?:,|;|\/|\s+e\s+|\s+ed\s+|\s+and\s+)\s*/i)
  const letters = tokens.map((t) => /^\(?([a-zA-Z])\)?$/.exec(t.trim())?.[1])
  if (options.length > 0 && letters.length > 0 && letters.every((l) => l !== undefined)) {
    return { letters: [...new Set(letters.map((l) => letterIndex(l!)))], text: '' }
  }
  const withLetter = /^\(?([a-zA-Z])\s*[).:–-]\s+(.+)$/.exec(v)
  if (withLetter && options.length > 0) return { letters: [letterIndex(withLetter[1]!)], text: '' }
  return { letters: [], text: v }
}

/** Estrae coppie numero/lettera ("1 B", "2) c", "04 B*"). L'asterisco segnala una risposta incerta. */
export function parseAnswerKey(lines: string[]): Map<number, KeyEntry> {
  const key = new Map<number, KeyEntry>()
  for (const line of lines) {
    for (const m of line.matchAll(KEY_PAIR_RE)) {
      key.set(Number(m[1]), { letter: m[2]!.toUpperCase(), uncertain: m[3] === '*' })
    }
  }
  return key
}

/** Una riga di chiave contiene quasi solo coppie numero/lettera, non frasi. */
function looksLikeKeyLine(line: string): boolean {
  const rest = line.replace(KEY_PAIR_RE, ' ').replace(/[\s|;,.:()–-]+/g, '')
  return rest.length <= 12 && new RegExp(KEY_PAIR_RE.source).test(line)
}

const sectionKeyOf = (n: string | number) => String(Number(n))

let keySeq = 0
const newKey = () => `c${Date.now().toString(36)}${(keySeq++).toString(36)}`

export function parseDocumentText(rawPages: PageText[]): ParsedDocument {
  const pages = stripRepeatedLines(rawPages)
  const notes: string[] = []
  const drafts: Draft[] = []
  const keys = new Map<string, Map<number, KeyEntry>>()
  const addKey = (section: string, entries: Map<number, KeyEntry>) => {
    const k = keys.get(section) ?? new Map<number, KeyEntry>()
    for (const [n, v] of entries) k.set(n, v)
    keys.set(section, k)
  }
  let current: Draft | null = null
  let sectionKey = ''
  let sectionLabel = ''
  let part: PartKind = null
  let lastNumber = 0
  let mode: 'questions' | 'key' | 'end' = 'questions'
  let endReached = false
  let preambleLines = 0
  let anonymousSection = 0
  const started = () => drafts.length > 0 || current !== null

  const close = () => {
    if (current) drafts.push(current)
    current = null
  }

  for (const p of pages) {
    p.lines.forEach((rawLine, i) => {
      const line = rawLine.trim()
      if (!line) return

      // Righe di chiave per sezione ("L002 01 B 02 C"), riconosciute ovunque tranne nel testo di una domanda.
      const sk = SECTION_KEY_LINE_RE.exec(line)
      if (sk && (mode !== 'questions' || !current)) {
        addKey(sectionKeyOf(sk[1]!), parseAnswerKey([sk[2]!]))
        return
      }
      if (END_RE.test(line) && started()) {
        close()
        mode = 'end'
        return
      }
      if (KEY_HEADER_RE.test(line) && started()) {
        close()
        if (mode === 'end') endReached = true
        mode = 'key'
        return
      }
      if (mode === 'end') return
      if (mode === 'key') {
        const q = QUESTION_RE.exec(line)
        const rest = q?.[3] ?? ''
        // Dopo la sezione finale si leggono solo le chiavi: un elenco numerato non è una domanda.
        if (q && rest.length > 25 && !/^[a-zA-Z]\b/.test(rest) && !endReached) {
          mode = 'questions'
          anonymousSection++
          sectionKey = `#${anonymousSection}`
          lastNumber = 0
        } else {
          if (looksLikeKeyLine(line)) addKey(sectionKey, parseAnswerKey([line]))
          return
        }
      }

      const sec = SECTION_RE.exec(line)
      if (sec && line.length <= 160 && !/\.{4,}/.test(line)) {
        close()
        sectionKey = sectionKeyOf(sec[2]!)
        sectionLabel = `${sec[1]![0]!.toUpperCase()}${sec[1]!.slice(1).toLowerCase()} ${sec[2]}`
        part = null
        lastNumber = 0
        return
      }
      if (PART_RE.test(line) && line.length <= 80) {
        close()
        part = /aperta/i.test(line) ? 'open' : /multipla|chius/i.test(line) ? 'multiple' : null
        return
      }

      const q = QUESTION_RE.exec(line)
      const opt = parseOption(line)
      const cur = current as Draft | null

      // Un'opzione con la lettera attesa ha la precedenza sul numero (es. "a) 1980").
      if (
        cur &&
        opt &&
        opt.letter === String.fromCharCode(65 + cur.options.length) &&
        cur.state !== 'answer' &&
        cur.state !== 'explanation'
      ) {
        cur.options.push({ letter: opt.letter, lines: [opt.text], marked: opt.marked })
        cur.state = 'options'
        return
      }

      if (q) {
        const n = Number(q[1] ?? q[2])
        const isNext = n === lastNumber + 1
        // Una numerazione che riparte da 1 apre una nuova sezione solo nei documenti senza intestazioni
        // di sezione: altrimenti è un elenco numerato dentro una risposta.
        const isRestart = n === 1 && lastNumber > 0 && !sectionLabel
        const isFirst = lastNumber === 0 && !cur
        if (isNext || isRestart || isFirst) {
          close()
          if (isRestart) {
            anonymousSection++
            sectionKey = `#${anonymousSection}`
            sectionLabel = ''
          }
          if (isFirst && n !== 1 && drafts.length === 0) notes.push(`La numerazione delle domande inizia da ${n}.`)
          let text = (q[3] ?? '').trim()
          const flagged = FLAG_RE.test(text)
          text = text.replace(FLAG_RE, '')
          current = {
            number: n,
            sectionKey,
            source: { page: p.page, line: i + 1, number: n, ...(sectionLabel ? { section: sectionLabel } : {}) },
            part,
            textLines: text ? [text] : [],
            options: [],
            answerLine: null,
            answerExtraLines: [],
            explanationLines: [],
            flagged,
            state: 'text'
          }
          lastNumber = n
          return
        }
      }

      if (!cur) {
        preambleLines++
        return
      }

      const ex = EXPLANATION_RE.exec(line)
      if (ex) {
        cur.explanationLines.push(ex[1]!)
        cur.state = 'explanation'
        return
      }
      const ans = ANSWER_LINE_RE.exec(line)
      if (ans && cur.answerLine === null && cur.state !== 'explanation') {
        cur.answerLine = ans[1]!.trim()
        cur.state = 'answer'
        return
      }
      if (FLAG_RE.test(line)) {
        cur.flagged = true
        const rest = line.replace(FLAG_RE, '').trim()
        if (rest) pushContinuation(cur, rest)
        return
      }
      pushContinuation(cur, line)
    })
  }
  close()

  if (preambleLines > 0) {
    notes.push(`${preambleLines} righe prima della prima domanda sono state ignorate (titoli, indice o istruzioni).`)
  }
  if (keys.size > 0) {
    const total = [...keys.values()].reduce((a, k) => a + k.size, 0)
    notes.push(`Trovata una chiave delle risposte con ${total} voci.`)
  }
  const counter = { unlettered: 0 }
  const candidates = drafts.map((d) => buildCandidate(d, keys, counter))
  if (counter.unlettered > 0) {
    notes.push(
      `${counter.unlettered} domande hanno opzioni senza lettere: sono state riconosciute come le righe che seguono una domanda terminata con "?" o ":". Le lettere A, B, C… seguono l’ordine del documento.`
    )
  }
  return { candidates, notes }
}

function pushContinuation(cur: Draft, line: string) {
  if (cur.state === 'explanation') cur.explanationLines.push(line)
  else if (cur.state === 'answer') cur.answerExtraLines.push(line)
  else if (cur.state === 'options') cur.options[cur.options.length - 1]!.lines.push(line)
  else cur.textLines.push(line)
}

function findKey(keys: Map<string, Map<number, KeyEntry>>, d: Draft): KeyEntry | undefined {
  const own = keys.get(d.sectionKey)?.get(d.number)
  if (own) return own
  // Documento senza sezioni con un'unica chiave: vale per tutte le domande.
  if (keys.size === 1 && keys.has('') && !d.sectionKey.startsWith('#')) return keys.get('')!.get(d.number)
  if (keys.size === 1 && keys.has('') && d.sectionKey === '') return keys.get('')!.get(d.number)
  return undefined
}

function buildCandidate(d: Draft, keys: Map<string, Map<number, KeyEntry>>, counter: { unlettered: number }): ImportCandidate {
  const issues: ImportIssue[] = []
  let textLines = d.textLines
  let options: CandidateOption[] = d.options.map((o) => ({
    text: cleanText(o.lines.join('\n')),
    isOriginalCorrect: o.marked
  }))
  let inlineAnswer = ''

  // Opzioni senza lettere: righe dopo la prima riga della domanda che termina con "?" o ":".
  if (options.length === 0 && d.answerLine === null && d.part !== 'open') {
    const k = textLines.findIndex((l) => /[?:]\s*$/.test(l))
    const rest = k >= 0 ? textLines.slice(k + 1) : []
    if (k >= 0 && rest.length >= 2 && rest.length <= 8 && rest.every((l) => l.length <= 300)) {
      options = rest.map((l) => ({ text: cleanText(l), isOriginalCorrect: false }))
      textLines = textLines.slice(0, k + 1)
      counter.unlettered++
    }
  }

  // Sezione "risposta aperta" con la risposta subito dopo il testo, senza etichetta.
  if (options.length === 0 && d.part === 'open' && d.answerLine === null && textLines.length > 1) {
    const k = textLines.findIndex((l) => /[.?]\s*$/.test(l))
    if (k >= 0 && k < textLines.length - 1) {
      inlineAnswer = cleanText(textLines.slice(k + 1).join('\n'))
      textLines = textLines.slice(0, k + 1)
      issues.push({
        code: 'estimated_split',
        severity: 'warning',
        message: 'Il punto in cui finisce la domanda e inizia la risposta è stimato: controllalo.'
      })
    }
  }

  const sources: Array<{ source: AnswerSource; letters: number[]; text: string }> = []
  if (options.some((o) => o.isOriginalCorrect)) {
    sources.push({ source: 'marked', letters: options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : [])), text: '' })
  }
  if (d.answerLine !== null) {
    const r = resolveAnswerValue(cleanText([d.answerLine, ...d.answerExtraLines].join('\n')), options)
    sources.push({ source: 'answer_line', letters: r.letters, text: r.text })
  }
  if (inlineAnswer) sources.push({ source: 'inline', letters: [], text: inlineAnswer })
  const entry = findKey(keys, d)
  if (entry) {
    sources.push({ source: 'answer_key', letters: [letterIndex(entry.letter)], text: '' })
    if (entry.uncertain) d.flagged = true
  }

  const candidate: ImportCandidate = {
    key: newKey(),
    include: true,
    kind: options.length >= 2 ? 'multiple_choice' : 'open',
    text: cleanText(textLines.join('\n')),
    options,
    originalAnswerText: '',
    notes: d.explanationLines.length ? `Spiegazione dal documento: ${cleanText(d.explanationLines.join('\n'))}` : '',
    answerSource: 'none',
    source: d.source,
    confidence: 1,
    issues,
    duplicate: null,
    edited: false
  }
  applyAnswerSources(candidate, sources)
  if (d.flagged) {
    candidate.issues.push({
      code: 'flagged_in_source',
      severity: 'warning',
      message: 'Il documento segnala questa risposta come incerta o da verificare.'
    })
  }
  if (options.length === 1) {
    candidate.kind = 'open'
    candidate.text = cleanText(`${candidate.text}\n${d.options[0]?.letter ?? 'A'}) ${options[0]!.text}`)
    candidate.options = []
    candidate.issues.push({
      code: 'single_option',
      severity: 'warning',
      message: 'È stata trovata una sola opzione: controlla se mancano le altre.'
    })
  }
  return candidate
}

/** Applica le risposte trovate (marcatura, riga "Risposta:", chiave) e registra i conflitti. */
export function applyAnswerSources(
  c: ImportCandidate,
  sources: Array<{ source: AnswerSource; letters: number[]; text: string }>
): void {
  if (sources.length === 0) return
  const first = sources[0]!
  c.answerSource = first.source

  if (c.kind === 'open') {
    const textual = sources.find((s) => s.text)
    if (textual) {
      c.originalAnswerText = textual.text
      c.answerSource = textual.source
    } else if (first.letters.length) {
      c.issues.push({
        code: 'no_options',
        severity: 'warning',
        message: 'È indicata una lettera come risposta, ma non sono state trovate opzioni.'
      })
    }
    return
  }

  const letterSources = sources.filter((s) => s.letters.length > 0)
  for (const t of sources.filter((s) => s.text && s.letters.length === 0)) {
    const match = c.options.findIndex((o) => o.text.toLowerCase() === t.text.toLowerCase())
    if (match >= 0) letterSources.push({ ...t, letters: [match] })
    else {
      c.issues.push({
        code: 'answer_text_unmatched',
        severity: 'warning',
        message: `La risposta indicata ("${t.text.slice(0, 80)}") non corrisponde esattamente a nessuna opzione.`
      })
    }
  }
  if (letterSources.length === 0) return
  const chosen = letterSources[0]!
  c.answerSource = chosen.source
  const outOfRange = chosen.letters.filter((i) => i < 0 || i >= c.options.length)
  if (outOfRange.length) {
    c.issues.push({
      code: 'answer_out_of_range',
      severity: 'error',
      message: `La risposta indicata (${outOfRange.map((i) => String.fromCharCode(65 + i)).join(', ')}) non corrisponde a nessuna opzione trovata.`
    })
  }
  c.options.forEach((o, i) => (o.isOriginalCorrect = chosen.letters.includes(i)))
  const sig = (l: number[]) => [...l].sort().join(',')
  const disagree = letterSources.slice(1).filter((s) => sig(s.letters) !== sig(chosen.letters))
  if (disagree.length) {
    const describe = (s: { source: AnswerSource; letters: number[] }) =>
      `${SOURCE_LABEL[s.source]}: ${s.letters.map((i) => String.fromCharCode(65 + i)).join(', ')}`
    c.issues.push({
      code: 'answer_conflict',
      severity: 'error',
      message: `Il documento indica risposte diverse (${[chosen, ...disagree].map(describe).join('; ')}). Scegli quella corretta.`
    })
  }
}

export const SOURCE_LABEL: Record<AnswerSource, string> = {
  marked: 'opzione marcata',
  answer_line: 'riga "Risposta"',
  answer_key: 'chiave delle risposte',
  inline: 'testo dopo la domanda',
  solutions_file: 'file delle soluzioni',
  csv_column: 'colonna del CSV',
  none: 'nessuna'
}
