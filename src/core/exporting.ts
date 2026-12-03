/**
 * Esportazione di domande e risultati: CSV per Excel (separatore ";" come nelle impostazioni italiane)
 * e una pagina HTML stampabile da cui il processo principale crea il PDF.
 * I testi vengono da documenti importati: in HTML si fa sempre l'escape, nel CSV si neutralizzano le formule.
 */
import { optionLetter } from './model'

export interface ExportQuestion {
  paniereName: string
  subjectName: string
  kind: 'multiple_choice' | 'open'
  text: string
  options: Array<{ text: string; correct: boolean }>
  answerText: string
  note: string
}

/** Cella CSV: virgolette raddoppiate e niente formule eseguibili all'apertura in Excel. */
export function csvCell(v: string | number): string {
  let s = String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

const csvLines = (rows: Array<Array<string | number>>) => `﻿${rows.map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`

export function questionsCsv(questions: ExportQuestion[], withAnswers: boolean): string {
  const maxOptions = questions.reduce((m, q) => Math.max(m, q.options.length), 0)
  const head = ['Paniere', 'Materia', 'Tipo', 'Domanda', ...Array.from({ length: maxOptions }, (_, i) => optionLetter(i))]
  if (withAnswers) head.push('Risposta esatta')
  head.push('Nota personale')
  const rows = questions.map((q) => {
    const r: Array<string | number> = [
      q.paniereName,
      q.subjectName,
      q.kind === 'open' ? 'Aperta' : 'Scelta multipla',
      q.text,
      ...Array.from({ length: maxOptions }, (_, i) => q.options[i]?.text ?? '')
    ]
    if (withAnswers) r.push(answerOf(q))
    r.push(q.note)
    return r
  })
  return csvLines([head, ...rows])
}

function answerOf(q: ExportQuestion): string {
  if (q.kind === 'open') return q.answerText
  return q.options.flatMap((o, i) => (o.correct ? [optionLetter(i)] : [])).join(', ')
}

export interface ExportSession {
  title: string
  createdAt: string
  finishedAt: string | null
  total: number
  correct: number
  wrong: number
  skipped: number
  score: number | null
}

export function resultsCsv(sessions: ExportSession[]): string {
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleString('it-IT') : '')
  return csvLines([
    ['Sessione', 'Iniziata', 'Conclusa', 'Domande', 'Giuste', 'Sbagliate', 'Saltate', 'Percentuale giuste', 'Punteggio'],
    ...sessions.map((s) => [
      s.title,
      day(s.createdAt),
      day(s.finishedAt),
      s.total,
      s.correct,
      s.wrong,
      s.skipped,
      s.total ? `${Math.round((s.correct / s.total) * 100)}%` : '',
      s.score ?? ''
    ])
  ])
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Pagina stampabile: domande numerate, con o senza risposte (in fondo, come chiave, oppure evidenziate). */
export function questionsHtml(title: string, questions: ExportQuestion[], opts: { withAnswers: boolean; answersAtEnd: boolean }): string {
  const h = escapeHtml
  const body = questions
    .map((q, n) => {
      const showInline = opts.withAnswers && !opts.answersAtEnd
      const opt = q.options
        .map(
          (o, i) =>
            `<li class="${showInline && o.correct ? 'ok' : ''}"><b>${optionLetter(i)}</b> ${showInline && o.correct ? `${h(o.text).replace(/ (\S+)$/, '&nbsp;$1')}&nbsp;✓` : h(o.text)}</li>`
        )
        .join('')
      const open =
        q.kind === 'open'
          ? showInline
            ? `<p class="ans"><b>Risposta:</b> ${h(q.answerText || '—')}</p>`
            : '<div class="lines"></div>'
          : ''
      const note = q.note ? `<p class="note"><b>Nota:</b> ${h(q.note)}</p>` : ''
      // Opzioni brevi su due colonne: più domande per pagina.
      const short = q.options.length > 0 && q.options.every((o) => o.text.length <= 45)
      return `<section class="q"><p class="qt"><span class="n">${n + 1}.</span> ${h(q.text)}</p>${opt ? `<ol${short ? ' class="two"' : ''}>${opt}</ol>` : ''}${open}${note}</section>`
    })
    .join('\n')
  const key =
    opts.withAnswers && opts.answersAtEnd
      ? `<section class="key"><h2>Risposte</h2><ol>${questions
          .map((q) => `<li>${h(q.kind === 'open' ? q.answerText || '—' : answerOf(q) || '—')}</li>`)
          .join('')}</ol></section>`
      : ''
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${h(title)}</title>
<style>
  @page { size: A4; margin: 12mm 13mm; }
  body { margin: 0; font: 10pt/1.35 "Segoe UI", Arial, sans-serif; color: #111; }
  h1 { font-size: 17pt; margin: 0 0 2mm; }
  .meta { color: #555; margin: 0 0 6mm; font-size: 9.5pt; }
  .q { break-inside: avoid; margin: 0 0 3.5mm; }
  .qt { margin: 0 0 1mm; font-weight: 600; }
  .n { color: #555; }
  ol { margin: 0; padding-left: 6mm; list-style: none; }
  li { margin: 0.3mm 0; }
  ol.two { columns: 2; column-gap: 6mm; }
  ol.two li { break-inside: avoid; }
  li b { display: inline-block; width: 5mm; }
  li.ok { font-weight: 700; }
  .ans, .note { margin: 1.5mm 0 0; }
  .note { color: #444; font-style: italic; }
  .lines { height: 18mm; border-bottom: 1px solid #bbb; background: repeating-linear-gradient(transparent 0 5.6mm, #ddd 5.6mm 5.8mm); }
  .key { break-before: page; }
  .key ol { list-style: decimal; padding-left: 8mm; columns: 3; }
</style></head><body>
<h1>${h(title)}</h1>
<p class="meta">${questions.length} domande · esportate da QUESITA il ${h(new Date().toLocaleDateString('it-IT'))}</p>
${body}
${key}
</body></html>`
}
