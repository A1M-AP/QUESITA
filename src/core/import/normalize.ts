/** Normalizzazioni che non alterano il significato del testo salvato. */

/** Unisce spazi multipli e a capo dovuti all'impaginazione, senza toccare parole e punteggiatura. */
export function cleanText(s: string): string {
  return s
    .replace(/­/g, '') // trattino morbido
    .replace(/[  -​ ]/g, ' ')
    .replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2') // parola spezzata a fine riga
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** Impronta per confrontare domande: minuscole, senza accenti, punteggiatura e spazi. */
export function fingerprint(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function letterIndex(letter: string): number {
  return letter.toUpperCase().charCodeAt(0) - 65
}
