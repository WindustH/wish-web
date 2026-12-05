// Turning what was thrown into words for the user.

/** An error's own message, or the value itself as text. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What went wrong in the server's words when it sent any (an API error's `detail`), else the
 *  error's own message. */
export function errorDetail(error: unknown): string {
  const value = error as { detail?: unknown; message?: unknown } | null | undefined;
  if (typeof value?.detail === 'string' && value.detail) return value.detail;
  if (typeof value?.message === 'string' && value.message) return value.message;
  return String(error ?? '');
}

/** Browser-owned validation. These codes are never inferred from exception text. */
export class WebError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'WebError';
  }
}

export const SESSION_PROVIDER_UNAVAILABLE = 'session.provider_unavailable';

export const outcomeUnknown = (code: unknown) =>
  code === 'operation.outcome_unknown' || code === 'mcp.outcome_unknown' || code === 'terminal.input_writer_closed';

/** Model-selection failures have a dedicated UI notice, not a transcript entry. Upstream
 * adapters sometimes wrap the provider's model_not_found code in a generic HTTP failure. */
export function modelSelectionFailure(error: unknown): boolean {
  const e = error as {
    code?: string;
    message?: string;
    detail?: string;
    details?: { code?: string; error?: { code?: string } };
  } | null;
  const missing = new Set([
    'web.model_unavailable',
    'web.model_provider_required',
    SESSION_PROVIDER_UNAVAILABLE,
    'model_not_found',
    'model_not_exist',
    'model.not_found',
    'session.model_unavailable',
  ]);
  if ([e?.code, e?.details?.code, e?.details?.error?.code].some((code) => code && missing.has(code))) return true;
  return /\bmodel_not_found\b|\bmodel_not_exist\b|\b(?:unknown model|model(?: id)?(?: [^\n]{1,100}?)? (?:does not exist|not found|was not found))\b|模型不存在/i.test(
    `${e?.message ?? ''} ${e?.detail ?? ''}`,
  );
}
