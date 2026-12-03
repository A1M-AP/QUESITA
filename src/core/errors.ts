import type { ZodError } from 'zod'

/** Errore mostrato all'utente: il messaggio è già in italiano e comprensibile. */
export class UserFacingError extends Error {
  constructor(
    message: string,
    readonly code: 'validation' | 'not_found' | 'conflict',
    readonly fields: Record<string, string> = {}
  ) {
    super(message)
    this.name = 'UserFacingError'
  }
}

export function fromZodError(error: ZodError): UserFacingError {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_'
    if (!(key in fields)) fields[key] = issue.message
  }
  const first = Object.values(fields)[0] ?? 'Dati non validi'
  return new UserFacingError(first, 'validation', fields)
}

const FEMININE = new Set(['Domanda', 'Materia', 'Lezione'])

export function notFound(what: string): UserFacingError {
  const suffix = FEMININE.has(what) ? 'a' : 'o'
  return new UserFacingError(`${what} non trovat${suffix} o già eliminat${suffix}`, 'not_found')
}
