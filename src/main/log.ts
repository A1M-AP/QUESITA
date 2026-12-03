import { appendFileSync, mkdirSync, statSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const MAX_BYTES = 1_000_000

/**
 * Log minimale su file. Registra solo eventi ed errori tecnici:
 * mai contenuti delle domande, documenti o segreti.
 */
export function createLogger(dir: string) {
  const file = join(dir, 'quesita.log')
  mkdirSync(dir, { recursive: true })
  const write = (level: string, message: string) => {
    try {
      try {
        if (statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`)
      } catch {
        // file non ancora esistente
      }
      appendFileSync(file, `${new Date().toISOString()} [${level}] ${message.replace(/\s+/g, ' ')}\n`)
    } catch {
      // il logging non deve mai bloccare l'app
    }
  }
  return {
    file,
    info: (m: string) => write('INFO', m),
    warn: (m: string) => write('WARN', m),
    error: (m: string, e?: unknown) =>
      write('ERROR', `${m}${e instanceof Error ? `: ${e.name}: ${e.message}` : ''}`)
  }
}
export type Logger = ReturnType<typeof createLogger>
