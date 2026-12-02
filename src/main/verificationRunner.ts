/**
 * Esecutore della coda di verifica nel processo principale: un lavoro alla volta, senza bloccare
 * l'interfaccia. Si ferma quando la coda è in pausa e si riprogramma per i tentativi futuri.
 */
import type { VerificationService } from '../core/verification/service'

export interface Runner {
  kick(): void
  stop(): void
  readonly busy: boolean
}

export function createRunner(
  service: VerificationService,
  isPaused: () => boolean,
  onError: (e: unknown) => void
): Runner {
  let busy = false
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = null

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (stopped || isPaused()) return
    const at = service.nextScheduledAt()
    if (!at) return
    const delay = Math.min(Math.max(500, Date.parse(at) - Date.now()), 2 ** 31 - 1)
    timer = setTimeout(() => void loop(), delay)
  }

  async function loop() {
    if (busy || stopped) return
    busy = true
    try {
      while (!stopped && !isPaused()) {
        const worked = await service.processNext()
        if (!worked) break
        // Lascia respirare il processo principale tra un lavoro e l'altro.
        await new Promise((r) => setImmediate(r))
      }
    } catch (e) {
      onError(e)
    } finally {
      busy = false
      schedule()
    }
  }

  return {
    kick: () => void loop(),
    stop: () => {
      stopped = true
      if (timer) clearTimeout(timer)
    },
    get busy() {
      return busy
    }
  }
}
