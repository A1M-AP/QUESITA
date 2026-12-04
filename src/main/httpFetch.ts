/**
 * GET con il modulo https di Node, per i servizi di ricerca. A differenza di net.fetch di Electron rispetta
 * gli header indicati, in particolare User-Agent: Wikimedia limita le richieste con lo User-Agent del browser.
 */
import { request } from 'node:https'

export function httpsFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    const headers = { ...(init.headers as Record<string, string> | undefined) }
    const req = request(String(input), { method: 'GET', headers, signal: init.signal ?? undefined, timeout: 20_000 }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size > 5 * 1024 * 1024) req.destroy(new Error('Risposta troppo grande'))
        else chunks.push(c)
      })
      res.on('end', () => {
        const status = res.statusCode ?? 500
        const h = new Headers()
        for (const [k, v] of Object.entries(res.headers)) if (typeof v === 'string') h.set(k, v)
        // Nessun reindirizzamento seguito (come redirect: 'error').
        if (status >= 300 && status < 400) return reject(new Error('Reindirizzamento non consentito'))
        resolve(new Response(status === 204 ? null : Buffer.concat(chunks), { status, headers: h }))
      })
      res.on('error', reject)
    })
    req.on('timeout', () => req.destroy(new Error('Tempo scaduto')))
    req.on('error', reject)
    req.end()
  })
}
