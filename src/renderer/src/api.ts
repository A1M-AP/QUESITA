import type { Api, ApiError, ApiMethod, ApiResult } from '../../shared/api'

declare global {
  interface Window {
    quesita: { call: (method: string, args: unknown[]) => Promise<ApiResult<unknown>> }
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

export function errorMessage(e: unknown): string {
  if (e instanceof ApiCallError) return e.detail.message
  return 'Si è verificato un errore imprevisto.'
}

export function fieldErrors(e: unknown): Record<string, string> {
  return e instanceof ApiCallError ? e.detail.fields : {}
}
