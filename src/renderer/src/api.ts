import type { Api, ApiError, ApiMethod, ApiResult } from '../../shared/api'

declare global {
  interface Window {
    quesita: {
      call: (method: string, args: unknown[]) => Promise<ApiResult<unknown>>
      pathForFile?: (file: File) => string
      startDrag?: (fileId: string) => void
    }
  }
}

export class ApiCallError extends Error {
  constructor(readonly detail: ApiError) {
    super(detail.message)
  }
}

/** Chiamata tipizzata al processo principale. Lancia ApiCallError con messaggio in italiano. */
export async function call<M extends ApiMethod>(
  method: M,
  ...args: Parameters<Api[M]>
): Promise<Awaited<ReturnType<Api[M]>>> {
  const result = await window.quesita.call(method, args)
  if (!result.ok) throw new ApiCallError(result.error)
  return result.value as Awaited<ReturnType<Api[M]>>
}

/** Percorsi dei file trascinati nella finestra (vuoto se non sono file del disco). */
export function droppedPaths(dt: DataTransfer | null): string[] {
  if (!dt || !window.quesita.pathForFile) return []
  return Array.from(dt.files)
    .map((f) => window.quesita.pathForFile!(f))
    .filter((p) => !!p)
}

/** Il trascinamento contiene file (e non testo o elementi dell'app). */
export const dragHasFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types).includes('Files')

/** Trascina fuori dall'app un file di una lezione. */
export function startFileDrag(fileId: string): void {
  window.quesita.startDrag?.(fileId)
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiCallError) return e.detail.message
  return 'Si è verificato un errore imprevisto.'
}

export function fieldErrors(e: unknown): Record<string, string> {
  return e instanceof ApiCallError ? e.detail.fields : {}
}
