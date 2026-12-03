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
