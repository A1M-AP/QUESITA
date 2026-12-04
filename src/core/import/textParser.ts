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
  /** Solo per i PDF: margine sinistro e carattere di ogni riga, allineati a `lines`. */
  meta?: Array<LineMeta | null>
}

export interface LineMeta {
  x: number
  font: string
}

export interface ParsedDocument {
  candidates: ImportCandidate[]
  notes: string[]
  /** Lettera sempre esatta dichiarata dal documento (es. "A"), se presente. */
  answerRule: string | null
  /** Sezioni trovate (titoli in maiuscolo, lezioni, capitoli), nell'ordine del documento. */
  sections: string[]
}

type KeyEntry = { letter: string; uncertain: boolean }

const MARK = String.raw`(?:\*|✓|✔|☑|\[[xX✓]\]|\(\s*[xX]\s*\))`
const QUESTION_RE =
  /^(?:(?:domanda|quesito)\s*n?[°º.]?\s*(\d{1,4})\s*[.):\]–-]?\s+|(?:d|q)?\s*(\d{1,4})\s*[.):\]–-](?!\d)(?!\s*(?:bis|ter|quater|quinquies|sexies|septies|octies|novies|decies)\b)\s*)(.*)$/i
const OPTION_RE = new RegExp(String.raw`^(${MARK})?\s*\(?([a-zA-Z])\s*[.):\]–-]\s*(${MARK})?\s*(.+)$`)
const TRAILING_MARK_RE = /\s*(?:\((?:corretta|esatta|giusta|risposta corretta)\)|\[(?:corretta|esatta)\]|✓|✔|☑|\*)\s*$/i
const ANSWER_LINE_RE = /^(?:risposta(?:\s+(?:corretta|esatta|giusta))?|soluzione|sol\.?|answer|r)\s*[:.=–-]\s*(.+)$/i
/**
 * Riga "Risposta: …": l'etichetta inizia con la maiuscola e, tranne "Sol.", non è seguita da un punto.
 * Così "r = Rettangolo()" (codice) o "soluzione. I vettori…" (testo che va a capo) restano testo.
 */
function answerLine(line: string): RegExpExecArray | null {
  const m = ANSWER_LINE_RE.exec(line)
  if (!m || !/^[A-Z]/.test(line)) return null
  if (/^(?:risposta(?:\s+\S+)?|soluzione|answer|r)\s*\./i.test(line)) return null
  return m
}
const EXPLANATION_RE = /^(?:spiegazione|motivazione|commento)\s*:\s*(.*)$/i
const SECTION_RE = /^(lezione|capitolo|modulo|unit[àa]|sezione)\s+(\d{1,4})\b(.*)$/i
const PART_RE = /^parte\s+[a-z](?:\s*[–\-:.]|\s*$)/i
/** Rimando alla pagina in coda a una riga, come " pag. 5" o " pag. 5–7". */
const LABELLED_RE = /^(?:domanda|quesito)\s*n?[°º.]?\s*\d{1,4}\b/i
/** Etichetta "ANALOGA" che alcuni file delle soluzioni mettono accanto alla domanda. */
const BADGE_RE = /\s+ANALOGA\s*$/
const PAGE_REF_RE = /\s+pag\.\s*\d{1,4}(?:\s*[–-]\s*\d{1,4})?\s*$/i
const FLAG_RE = /\s*\bDA VERIFICARE\b\s*$/
const KEY_HEADER_RE =
  /^(?:\d+\.\s*)?(?:soluzioni|risposte(?:\s+(?:corrette|esatte))?|chiave(?:\s+(?:delle|di))?\s+risposte.*|correttore|answer\s+key|griglia\s+(?:delle\s+)?(?:risposte|soluzioni))\s*:?\s*$/i
const END_RE = /^(?:sezione finale|riepilogo delle soluzioni|indice analitico|appendice)\b/i
const KEY_PAIR_RE = /(\d{1,4})\s*[.):=–-]?\s*([a-zA-Z])(\*?)(?![a-zA-Z])/g
const SECTION_KEY_LINE_RE = /^[A-Za-z]{1,3}\s*(\d{1,4})\s+((?:\d{1,4}\s*[.):=–-]?\s*[a-zA-Z]\*?\s*)+)$/
/** Titolo di sezione tutto maiuscolo, come "DIRITTO PENALE". */
const HEADING_RE = /^[A-ZÀ-Ý][A-ZÀ-Ý'’ ]{5,79}$/
/** Parole maiuscole ripetute in coda alle righe (intestazioni di pagina incollate al testo, es. "BANCA DATI"). */
const TAIL_RE = /^(.*[a-zà-ý0-9.,;:)"'»?])\s+((?:[A-ZÀ-Ý]{2,}\s+){1,4}[A-ZÀ-Ý]{2,})$/
const RULE_RES: Array<[RegExp, string | null]> = [
  [
    /risposta\s+(?:indicata\s+)?(?:con\s+)?(?:la\s+)?lettera\s+["“”'«]?\s*([A-E])\s*["“”'»]?\s+è\s+sempre\s+(?:quella\s+)?(?:esatta|corretta|giusta)/i,
    null
  ],
  [/(?:la\s+)?prima\s+risposta\s+è\s+sempre\s+(?:quella\s+)?(?:esatta|corretta|giusta)/i, 'A']
]

/**
 * Regola dichiarata dal documento, come nelle banche dati dei concorsi:
 * «La risposta indicata con la lettera "A" è sempre quella esatta».
 */
export function detectAnswerRule(pages: PageText[]): string | null {
  const head = pages
    .flatMap((p) => p.lines)
    .slice(0, 400)
    .join(' ')
    .replace(/\s+/g, ' ')
  for (const [re, fixed] of RULE_RES) {
    const m = re.exec(head)
    if (m) return (fixed ?? m[1]!).toUpperCase()
  }
  return null
}

const titleCase = (s: string) => {
  const t = s.trim().replace(/\s+/g, ' ').toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const PAGE_NUMBER_RE = /^(?:pag(?:ina)?\.?\s*)?\d{1,4}(?:\s*(?:\/|di|of)\s*\d{1,4})?$/i

type PartKind = 'multiple' | 'open' | null

interface Draft {
  number: number
  sectionKey: string
  source: SourceRef
  part: PartKind
  textLines: string[]
  /** Margine e carattere delle righe di testo (solo PDF), allineati a textLines. */
  textMeta: Array<LineMeta | null>
  options: Array<{ letter: string; lines: string[]; marked: boolean }>
  /** Tutte le righe di testo e opzioni così come sono nel file, con il loro layout (per rifare la divisione). */
  rawLines: string[]
  rawMeta: Array<LineMeta | null>
  /** Una lettera è ricomparsa fuori sequenza ("a) b) … a)"): le lettere sono un elenco dentro le opzioni. */
  letterRestart: boolean
  answerLine: string | null
  answerExtraLines: string[]
  explanationLines: string[]
  flagged: boolean
  state: 'text' | 'options' | 'answer' | 'explanation'
}

const looksStructural = (l: string) =>
  QUESTION_RE.test(l) ||
  OPTION_RE.test(l) ||
  answerLine(l) !== null ||
  SECTION_RE.test(l) ||
  PART_RE.test(l) ||
  EXPLANATION_RE.test(l) ||
  KEY_HEADER_RE.test(l)

/** Ricompone intestazioni spezzate su due righe, come "Lezione" seguita da "018". */
type MLine = { l: string; m: LineMeta | null }

function joinSplitSectionHeaders(lines: MLine[]): MLine[] {
  const out: MLine[] = []
  const at = (i: number) => lines[i]?.l.trim() ?? ''
  for (let i = 0; i < lines.length; i++) {
    const t = at(i)
    const next = at(i + 1)
    if (/^(lezione|capitolo|modulo|unit[àa]|sezione)$/i.test(t) && /^\d{1,4}$/.test(next)) {
      out.push({ l: `${t} ${next}`, m: lines[i]!.m })
      i++
      continue
    }
    // Intestazione su più righe con il titolo prima del numero: "Lezione Requisiti del…", "Qualità", "002".
    const word = /^(lezione|capitolo|modulo|unit[àa]|sezione)\s+(?!\d)\S/i.exec(t)
    if (word && t.length <= 160) {
      const j = [1, 2, 3].find((d) => /^\d{1,4}$/.test(at(i + d)))
      if (j !== undefined && lines.slice(i + 1, i + j).every((x) => !looksStructural(x.l.trim()))) {
        out.push({ l: `${word[1]} ${at(i + j)}`, m: lines[i]!.m })
        i += j
        continue
      }
    }
    out.push(lines[i]!)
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
  const tails = new Map<string, number>()
  for (const p of pages) {
    for (const l of p.lines) {
      const m = TAIL_RE.exec(l.trim())
      if (m) tails.set(m[2]!, (tails.get(m[2]!) ?? 0) + 1)
    }
  }
  const tailMin = Math.max(5, Math.ceil(pages.length * 0.3))
  const strippedTails = new Set([...tails].filter(([, n]) => n >= tailMin).map(([t]) => t))
  const untail = (l: string) => {
    if (strippedTails.size === 0) return l
    const m = TAIL_RE.exec(l.trim())
    return m && strippedTails.has(m[2]!) ? m[1]! : l
  }
  return pages.map((p) => {
    const joined = joinSplitSectionHeaders(p.lines.map((l, i) => ({ l: untail(l), m: p.meta?.[i] ?? null })))
    // Un numero da solo è un numero di pagina solo in cima o in fondo alla pagina:
    // in mezzo può essere un'opzione ("4", "2", "1", "3").
    const edge = (i: number) => pages.length === 1 || i < 3 || i >= joined.length - 3
    const kept = joined.filter(({ l }, i) => {
      const t = l.trim()
      if (!t) return false
      if (PAGE_NUMBER_RE.test(t) && (edge(i) || !/^\d{1,4}$/.test(t))) return false
      if (/^powered by\b/i.test(t)) return false
      if (pages.length >= 3 && repeated.has(keyOf(t))) return false
      if (strippedTails.has(t)) return false
      return (global.get(keyOf(t)) ?? 0) < 8
    })
    return {
      page: p.page,
      lines: kept.map((x) => x.l),
      ...(p.meta ? { meta: kept.map((x) => x.m) } : {})
    }
  })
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
    return {
      letters: [...new Set(letters.map((l) => letterIndex(l!)))],
      text: ''
    }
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
      key.set(Number(m[1]), {
        letter: m[2]!.toUpperCase(),
        uncertain: m[3] === '*'
      })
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
  const answerRule = detectAnswerRule(rawPages)
  // Un titolo maiuscolo ripetuto su molte pagine è un'intestazione, non una sezione.
  const headingCount = new Map<string, number>()
  for (const p of pages)
    for (const l of p.lines) if (HEADING_RE.test(l.trim())) headingCount.set(l.trim(), (headingCount.get(l.trim()) ?? 0) + 1)
  let headingPending = false
  // Un solo titolo maiuscolo è il titolo del documento: le sezioni servono solo se sono almeno due.
  const useHeadings = [...headingCount].filter(([h, n]) => n <= 3 && /[A-ZÀ-Ý]{3,}/.test(h)).length >= 2
  // Documenti che scrivono "DOMANDA 01" / "Quesito 3": le righe "1." sono elenchi dentro le risposte.
  const labelled = pages.reduce((a, p) => a + p.lines.filter((l) => LABELLED_RE.test(l.trim())).length, 0) >= 5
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
      const m = p.meta?.[i] ?? null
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
      // "Parte A" è un titolo solo fuori dal testo di una domanda ("…in parte a privata dimora" non lo è).
      const curP = current as Draft | null
      if (
        PART_RE.test(line) &&
        line.length <= 80 &&
        (!curP || curP.state === 'options' || curP.state === 'explanation' || curP.state === 'answer')
      ) {
        close()
        part = /aperta/i.test(line) ? 'open' : /multipla|chius/i.test(line) ? 'multiple' : null
        return
      }
      // Titolo di materia in maiuscolo ("DIRITTO PENALE"): prima della prima domanda o dopo le opzioni.
      const curH = current as Draft | null
      if (
        useHeadings &&
        HEADING_RE.test(line) &&
        /[A-ZÀ-Ý]{3,}/.test(line) &&
        (headingCount.get(line) ?? 0) <= 3 &&
        (!curH || (curH.state === 'options' && curH.options.length >= 2))
      ) {
        close()
        sectionLabel = titleCase(line)
        headingPending = true
        return
      }

      const q = labelled && !LABELLED_RE.test(line) ? null : QUESTION_RE.exec(line)
      // Nella parte "risposta aperta" le righe "a) …" sono un elenco dentro la risposta, non opzioni.
      const opt = part === 'open' ? null : parseOption(line)
      const cur = current as Draft | null

      // Un'opzione con la lettera attesa ha la precedenza sul numero (es. "a) 1980").
      if (
        cur &&
        opt &&
        opt.letter === String.fromCharCode(65 + cur.options.length) &&
        cur.state !== 'answer' &&
        cur.state !== 'explanation'
      ) {
        cur.options.push({
          letter: opt.letter,
          lines: [opt.text],
          marked: opt.marked
        })
        cur.state = 'options'
        cur.rawLines.push(line)
        cur.rawMeta.push(m)
        return
      }
      if (cur && opt && cur.options.length > 0 && cur.state === 'options') cur.letterRestart = true

      if (q) {
        const n = Number(q[1] ?? q[2])
        const isNext = n === lastNumber + 1
        // Una numerazione che riparte da 1 apre una nuova sezione solo nei documenti senza intestazioni
        // di sezione: altrimenti è un elenco numerato dentro una risposta.
        const afterHeading = headingPending && n === 1 && lastNumber > 0
        const isRestart = (n === 1 && lastNumber > 0 && !sectionLabel) || afterHeading
        const isFirst = lastNumber === 0 && !cur
        if (isNext || isRestart || isFirst) {
          close()
          if (isRestart) {
            anonymousSection++
            sectionKey = `#${anonymousSection}`
            if (!afterHeading) sectionLabel = ''
          }
          headingPending = false
          if (isFirst && n !== 1 && drafts.length === 0) notes.push(`La numerazione delle domande inizia da ${n}.`)
          // Rimando alla pagina del paniere in coda alla domanda ("… outsourcing? pag. 5").
          let text = (q[3] ?? '').trim().replace(PAGE_REF_RE, '').replace(BADGE_RE, '')
          const flagged = FLAG_RE.test(text)
          text = text.replace(FLAG_RE, '')
          current = {
            number: n,
            sectionKey,
            source: {
              page: p.page,
              line: i + 1,
              number: n,
              ...(sectionLabel ? { section: sectionLabel } : {})
            },
            part,
            textLines: text ? [text] : [],
            textMeta: text ? [m] : [],
            options: [],
            rawLines: text ? [text] : [],
            rawMeta: text ? [m] : [],
            letterRestart: false,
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
      const ans = answerLine(line)
      if (ans && cur.answerLine === null && cur.state !== 'explanation') {
        cur.answerLine = ans[1]!.trim()
        cur.state = 'answer'
        return
      }
      if (FLAG_RE.test(line)) {
        cur.flagged = true
        const rest = line.replace(FLAG_RE, '').trim()
        if (rest) pushContinuation(cur, rest, m)
        return
      }
      pushContinuation(cur, cur.state === 'text' ? line.replace(BADGE_RE, '') : line, m)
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
  const fullLine = fullLineLength(pages)
  const candidates = drafts.map((d) => buildCandidate(d, keys, counter, answerRule, fullLine))
  if (answerRule) {
    const used = candidates.filter((c) => c.answerSource === 'document_rule').length
    notes.push(
      `Il documento dichiara che la risposta ${answerRule} è sempre quella esatta: la regola è stata applicata a ${used} domande senza altre indicazioni.`
    )
  }
  const sections = [...new Set(candidates.flatMap((c) => (c.source.section ? [c.source.section] : [])))]
  if (sections.length > 1) notes.push(`Sezioni trovate: ${sections.join(', ')}.`)
  if (counter.unlettered > 0) {
    notes.push(
      `${counter.unlettered} domande hanno opzioni senza lettere: sono state riconosciute come le righe che seguono una domanda terminata con "?" o ":". Le lettere A, B, C… seguono l’ordine del documento.`
    )
  }
  return { candidates, notes, answerRule, sections }
}

/**
 * Opzione incollata alla riga precedente, come "…giudiziariaE) La libertà…": se dentro la riga compare
 * la lettera attesa seguita da ")", la riga si divide e l'opzione successiva riparte da lì.
 */
function splitGluedOption(cur: Draft, line: string): boolean {
  if (cur.state !== 'options' || cur.options.length === 0) return false
  const next = String.fromCharCode(65 + cur.options.length)
  const m = new RegExp(String.raw`^(.*[a-zà-ý.,;:])[\s\x00-\x1f]*(${next})\)\s+(\S.*)$`).exec(line)
  if (!m || m[1]!.trim().length < 2) return false
  cur.options[cur.options.length - 1]!.lines.push(m[1]!)
  cur.options.push({ letter: next, lines: [m[3]!], marked: false })
  return true
}

function pushContinuation(cur: Draft, line: string, meta: LineMeta | null = null) {
  if (cur.state === 'text' || cur.state === 'options') {
    cur.rawLines.push(line)
    cur.rawMeta.push(meta)
  }
  if (splitGluedOption(cur, line)) return
  if (cur.state === 'explanation') cur.explanationLines.push(line)
  else if (cur.state === 'answer') cur.answerExtraLines.push(line)
  else if (cur.state === 'options') cur.options[cur.options.length - 1]!.lines.push(line)
  else {
    cur.textLines.push(line)
    cur.textMeta.push(meta)
  }
}

/**
 * Divisione dal layout del PDF, quando c'è: il testo della domanda ha un carattere diverso da quello
 * delle opzioni e ogni opzione inizia con lo stesso rientro, mentre le righe che vanno a capo hanno un
 * altro margine. Restituisce null se il documento non ha queste differenze.
 */
export function splitByLayout(
  lines: string[],
  meta: Array<LineMeta | null>,
  open = false
): { question: string[]; rest: string[]; restMeta: LineMeta[] } | null {
  if (lines.length < 2 || meta.length !== lines.length) return null
  if (meta.some((x) => !x || !x.font)) return null
  const ms = meta as LineMeta[]
  const qFont = ms[0]!.font
  let k = 0
  while (k + 1 < lines.length && ms[k + 1]!.font === qFont) k++
  const restMeta = ms.slice(k + 1)
  if (restMeta.length === 0) return null
  // Nelle risposte aperte qualche parola in grassetto può avere il carattere della domanda: conta solo
  // dove cambia per la prima volta. Per le opzioni invece il carattere deve restare diverso.
  if (!open && restMeta.some((x) => x.font === qFont)) return null
  return { question: lines.slice(0, k + 1), rest: lines.slice(k + 1), restMeta }
}

/** Raggruppa le righe delle opzioni: una nuova opzione inizia al rientro della prima. */
export function groupOptionsByIndent(allRest: string[], allMeta: LineMeta[], fullLine: number): string[] {
  // Righe con un altro carattere e fuori dal margine delle opzioni (es. l'intestazione della pagina
  // successiva, "Set Domande: …") non fanno parte delle opzioni.
  const optFont = allMeta[0]!.font
  const optX0 = allMeta[0]!.x
  const keep = allMeta.map((m) => m.font === optFont || Math.abs(m.x - optX0) < 2 || m.x < optX0)
  const rest = allRest.filter((_, i) => keep[i])
  const restMeta = allMeta.filter((_, i) => keep[i])
  const optX = restMeta[0]!.x
  if (restMeta.every((x) => Math.abs(x.x - optX) < 2)) return joinWrappedLines(rest, fullLine)
  const out: string[] = []
  rest.forEach((l, i) => {
    if (out.length === 0 || Math.abs(restMeta[i]!.x - optX) < 2) out.push(l)
    else out[out.length - 1] = `${out[out.length - 1]} ${l}`
  })
  return out
}

/**
 * Lunghezza di una riga "piena" del documento (che arriva al margine destro): il 98° percentile
 * delle lunghezze, ridotto per i caratteri proporzionali. Serve a riconoscere le righe che vanno a capo.
 */
export function fullLineLength(pages: PageText[]): number {
  const lens = pages
    .flatMap((p) => p.lines.map((l) => l.trim().length))
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  if (lens.length < 20) return Infinity
  const top = lens[Math.floor(lens.length * 0.98)]!
  return top >= 60 ? Math.floor(top * 0.78) : Infinity
}

/**
 * Ricompone le opzioni senza lettere che vanno a capo: una riga piena che non finisce con un punto
 * continua nella riga successiva, se questa non inizia con la maiuscola.
 */
export function joinWrappedLines(lines: string[], fullLine: number): string[] {
  const out: string[] = []
  let wraps = false
  for (const l of lines) {
    // Una riga che inizia con la maiuscola dopo una riga piena è di solito una nuova opzione.
    if (wraps && out.length > 0 && !/^[A-ZÀ-Ý]/.test(l)) out[out.length - 1] = `${out[out.length - 1]} ${l}`
    else out.push(l)
    wraps = l.length >= fullLine && !/[.?!;]["'”»)]?\s*$/.test(l)
  }
  return out
}

function findKey(keys: Map<string, Map<number, KeyEntry>>, d: Draft): KeyEntry | undefined {
  const own = keys.get(d.sectionKey)?.get(d.number)
  if (own) return own
  // Documento senza sezioni con un'unica chiave: vale per tutte le domande.
  if (keys.size === 1 && keys.has('') && !d.sectionKey.startsWith('#')) return keys.get('')!.get(d.number)
  if (keys.size === 1 && keys.has('') && d.sectionKey === '') return keys.get('')!.get(d.number)
  return undefined
}

function buildCandidate(
  d: Draft,
  keys: Map<string, Map<number, KeyEntry>>,
  counter: { unlettered: number },
  answerRule: string | null,
  fullLine = Infinity
): ImportCandidate {
  const issues: ImportIssue[] = []
  let textLines = d.textLines
  let options: CandidateOption[] = d.options.map((o) => ({
    text: cleanText(o.lines.join('\n')),
    isOriginalCorrect: o.marked
  }))
  let inlineAnswer = ''

  // Lettere fuori sequenza ("a) … b) … a) …"): sono elenchi dentro le opzioni. Se il layout del PDF mostra
  // dove inizia ogni opzione (stesso rientro, un altro carattere rispetto alla domanda), vale quello.
  if (d.letterRestart && d.answerLine === null) {
    const raw = splitByLayout(d.rawLines, d.rawMeta)
    const opts = raw ? groupOptionsByIndent(raw.rest, raw.restMeta, fullLine) : []
    if (raw && opts.length >= 2 && opts.length <= 10 && opts.every((l) => l.length <= 1500)) {
      options = opts.map((l) => {
        const marked = TRAILING_MARK_RE.test(l)
        return { text: cleanText(marked ? l.replace(TRAILING_MARK_RE, '') : l), isOriginalCorrect: marked }
      })
      textLines = raw.question
    }
  }

  // Opzioni senza lettere: righe dopo la prima riga della domanda che termina con "?" o ":".
  const layout = splitByLayout(textLines, d.textMeta)
  if (options.length === 0 && d.answerLine === null && d.part !== 'open' && layout) {
    const opts = groupOptionsByIndent(layout.rest, layout.restMeta, fullLine)
    if (opts.length >= 2 && opts.length <= 10 && opts.every((l) => l.length <= 900)) {
      options = opts.map((l) => ({ text: cleanText(l), isOriginalCorrect: false }))
      textLines = layout.question
      counter.unlettered++
    }
  }
  if (options.length === 0 && d.answerLine === null && d.part !== 'open') {
    const k = textLines.findIndex((l) => /[?:]\s*$/.test(l))
    const rest = k >= 0 ? joinWrappedLines(textLines.slice(k + 1), fullLine) : []
    if (k >= 0 && rest.length >= 2 && rest.length <= 8 && rest.every((l) => l.length <= 900)) {
      options = rest.map((l) => ({
        text: cleanText(l),
        isOriginalCorrect: false
      }))
      textLines = textLines.slice(0, k + 1)
      counter.unlettered++
    }
  }

  // Sezione "risposta aperta" con la risposta subito dopo il testo, senza etichetta.
  if (options.length === 0 && d.part === 'open' && d.answerLine === null && textLines.length > 1) {
    // Con il layout del PDF il confine è certo: la risposta ha un altro carattere.
    const openLayout = splitByLayout(textLines, d.textMeta, true)
    if (openLayout) {
      // Righe in grassetto subito dopo la domanda (es. l'intestazione di una tabella nella risposta) hanno lo
      // stesso carattere: se una riga prima della fine termina con "?", la domanda finisce lì.
      let q = openLayout.question
      let rest = openLayout.rest
      const lastAsk = q.findLastIndex((l) => /\?["'”»)]?\s*$/.test(l))
      if (lastAsk >= 0 && lastAsk < q.length - 1) {
        rest = [...q.slice(lastAsk + 1), ...rest]
        q = q.slice(0, lastAsk + 1)
      }
      inlineAnswer = cleanText(rest.join('\n'))
      textLines = q
    }
    const k = inlineAnswer ? -1 : textLines.findIndex((l) => /[.?]\s*$/.test(l))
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

  const sources: Array<{
    source: AnswerSource
    letters: number[]
    text: string
  }> = []
  if (options.some((o) => o.isOriginalCorrect)) {
    sources.push({
      source: 'marked',
      letters: options.flatMap((o, i) => (o.isOriginalCorrect ? [i] : [])),
      text: ''
    })
  }
  if (d.answerLine !== null) {
    const r = resolveAnswerValue(cleanText([d.answerLine, ...d.answerExtraLines].join('\n')), options)
    sources.push({ source: 'answer_line', letters: r.letters, text: r.text })
  }
  if (inlineAnswer) sources.push({ source: 'inline', letters: [], text: inlineAnswer })
  const entry = findKey(keys, d)
  if (entry) {
    sources.push({
      source: 'answer_key',
      letters: [letterIndex(entry.letter)],
      text: ''
    })
    if (entry.uncertain) d.flagged = true
  }
  if (sources.length === 0 && answerRule && options.length >= 2 && letterIndex(answerRule) < options.length) {
    sources.push({
      source: 'document_rule',
      letters: [letterIndex(answerRule)],
      text: ''
    })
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
export function applyAnswerSources(c: ImportCandidate, sources: Array<{ source: AnswerSource; letters: number[]; text: string }>): void {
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

/**
 * Toglie le risposte assegnate dalla regola del documento, lasciando la regola come "trovata, da confermare".
 * Si usa quando l'utente ha scelto di non applicarla da sola.
 */
export function withoutAnswerRule<
  T extends {
    candidates: ImportCandidate[]
    report: {
      notes: string[]
      answerRule?: string | null
      detectedAnswerRule?: string | null
    }
  }
>(file: T): T {
  if (!file.report.answerRule) return file
  return {
    ...file,
    candidates: file.candidates.map((c) =>
      c.answerSource === 'document_rule'
        ? {
            ...c,
            answerSource: 'none' as const,
            options: c.options.map((o) => ({ ...o, isOriginalCorrect: false }))
          }
        : c
    ),
    report: {
      ...file.report,
      notes: file.report.notes.filter((n) => !n.startsWith('Il documento dichiara che la risposta')),
      answerRule: null,
      detectedAnswerRule: file.report.answerRule
    }
  }
}

export const SOURCE_LABEL: Record<AnswerSource, string> = {
  marked: 'opzione marcata',
  answer_line: 'riga "Risposta"',
  answer_key: 'chiave delle risposte',
  inline: 'testo dopo la domanda',
  solutions_file: 'file delle soluzioni',
  csv_column: 'colonna del CSV',
  document_rule: 'regola del documento',
  none: 'nessuna'
}
