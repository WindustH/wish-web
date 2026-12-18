// HTTP client. DOM-free (fetch + AbortController only) so shells reuse it.
// All errors normalize to ApiError {status, code, title, detail, retryable}.
import { foregroundReadDelay } from './foregroundReads.ts';
import { cfg } from '../config.ts';
import { setConnectionScope } from '../connectionScope.ts';
export { getConnectionScope } from '../connectionScope.ts';
import { outcomeUnknown } from '../errors.ts';
import {
  API_CONTRACT,
  CONTRACT_HEADER,
  CONTRACT_MISMATCH,
  pairedSignal,
  PairingError,
  rejectPairing,
} from './pairing.ts';
import { createAbortScope } from '../util/abortScope.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  title: string;
  detail: string;
  retryable: boolean;
  readonly details?: unknown;
  constructor(status: number, code: string, title: string, detail: string, retryable: boolean, details?: unknown) {
    // Server errors carry one message as both title and detail; say it once.
    const head = title || code || status;
    super(!detail || detail === head ? String(head) : `${head}: ${detail}`);
    this.name = 'ApiError';
    this.details = details;
    this.status = status;
    this.code = code || String(status);
    this.title = title;
    this.detail = detail || '';
    this.retryable = Boolean(retryable);
  }
}

export const isApiError = (error: unknown, code: string, status?: number): error is ApiError =>
  error instanceof ApiError && error.code === code && (status === undefined || error.status === status);

export interface RequestOptions {
  body?: unknown;
  query?: object;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Send `body` as is (bytes) instead of JSON. */
  raw?: boolean;
  /** How long to wait, for the few calls that can take longer than the configured timeout. */
  timeoutMs?: number;
  /** Opt in only for cheap, idempotent reads during page transitions. */
  retryGateway?: boolean;
}

// One backend base URL; browsers resolve the relative default against their origin.
function createClient(initialBase: string) {
  let baseUrl = initialBase;
  let resolvedBase: string | null = null;
  const setBaseUrl = (url: string, storageScope = url) => {
    setConnectionScope(storageScope);
    baseUrl = url;
    resolvedBase = null;
  };
  const getBaseUrl = () => baseUrl;
  function absoluteBase(): string {
    if (resolvedBase) return resolvedBase;
    if (/^https?:\/\//i.test(baseUrl)) {
      resolvedBase = baseUrl.replace(/\/+$/, '');
    } else {
      const loc = globalThis.location;
      if (!loc?.origin) {
        throw new ApiError(
          0,
          'base-url-missing',
          'base-url-missing',
          `core used outside a browser must call setBaseUrl() with an absolute URL (got ${JSON.stringify(baseUrl)})`,
          false,
        );
      }
      resolvedBase = new URL(baseUrl, loc.origin).href.replace(/\/+$/, '');
    }
    return resolvedBase;
  }
  const grantUrl = (path: string) => absoluteBase() + path;
  const absUrl = grantUrl;
  const api = async (method: string, path: string, opts?: RequestOptions) => request(method, absUrl(path), opts);
  // Whether a URL addresses this backend, so it may carry the access token.
  const isApiUrl = (url: string | URL) => {
    try {
      return new URL(String(url), globalThis.location?.href).href.startsWith(absoluteBase() + '/');
    } catch {
      return false;
    }
  };
  return {
    setBaseUrl,
    getBaseUrl,
    absUrl,
    grantUrl,
    api,
    isApiUrl,
    get: (path: string, opts?: RequestOptions) => api('GET', path, opts),
    post: (path: string, body?: unknown, opts?: RequestOptions) => api('POST', path, { ...opts, body }),
    patch: (path: string, body?: unknown, opts?: RequestOptions) => api('PATCH', path, { ...opts, body }),
    put: (path: string, body?: unknown, opts?: RequestOptions) => api('PUT', path, { ...opts, body }),
    del: (path: string, opts?: RequestOptions) => api('DELETE', path, opts),
  };
}

export const { get, post, patch, put, del, api, absUrl, grantUrl, getBaseUrl, setBaseUrl, isApiUrl } = createClient(
  cfg.api.baseUrl,
);

// A backend reached directly (not through the page's own proxy) needs its access
// token on every request; the proxy adds it server-side otherwise.
let accessToken = '';
export const setAccessToken = (token: string | null | undefined) => {
  accessToken = token || '';
};
export const authHeaders = (): Record<string, string> =>
  accessToken ? { authorization: `Bearer ${accessToken}` } : {};
const isManagementUrl = isApiUrl;

/** An <img> or <a> cannot send the management header, even with no configured bearer. */
export const needsAccessToken = (url: string) => isManagementUrl(url);

function managementHeaders(init?: HeadersInit) {
  const headers = new Headers(init);
  for (const [name, value] of Object.entries(authHeaders())) headers.set(name, value);
  headers.set(CONTRACT_HEADER, String(API_CONTRACT));
  return headers;
}

function managementRefused(signal: AbortSignal | undefined, details: unknown) {
  const expected = details && typeof details === 'object' && 'expected' in details ? details.expected : undefined;
  const error = new PairingError(
    'mismatch',
    typeof expected === 'number' && Number.isSafeInteger(expected) ? expected : undefined,
  );
  if (signal) rejectPairing(signal, error);
  return error;
}

/** Browser resources and SSE reuse the same admission and header policy as JSON requests. */
export async function apiFetch(url: string, init: RequestInit = {}) {
  if (!isManagementUrl(url)) {
    // Packaged links only use this branch for already signed read grants. Never
    // send a management mutation outside the configured API.
    if (!['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase())) throw new PairingError('mismatch');
    return fetch(url, init);
  }
  const epoch = pairedSignal();
  const signals = [epoch, init.signal].filter((s): s is AbortSignal => !!s);
  // A fetch resolves at headers, not end of body. Its signal must keep following
  // both sources through media reads, SSE heartbeats, and stream cancellation.
  const fallback = signals.length > 1 && typeof AbortSignal.any !== 'function' ? createAbortScope(signals) : undefined;
  const signal = fallback?.signal ?? (signals.length > 1 ? AbortSignal.any(signals) : signals[0]);
  try {
    signal?.throwIfAborted();
    const response = await fetch(url, { ...init, headers: managementHeaders(init.headers), signal, redirect: 'error' });
    signal?.throwIfAborted();
    if (response.status === 409) {
      const issue = (
        await response
          .clone()
          .json()
          .catch(() => null)
      )?.error;
      signal?.throwIfAborted();
      if (issue?.code === CONTRACT_MISMATCH) throw managementRefused(epoch, issue.details);
    }
    signal?.throwIfAborted();
    if (fallback && response.body) return releaseWithBody(response, fallback.dispose);
    fallback?.dispose();
    return response;
  } catch (error) {
    fallback?.dispose();
    throw error;
  }
}

/** Older WebViews lack signal.any; own the listener lifetime through the body instead. */
function releaseWithBody(response: Response, dispose: () => void): Response {
  const reader = response.body!.getReader();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          dispose();
          controller.close();
        } else controller.enqueue(value);
      } catch (error) {
        dispose();
        controller.error(error);
      }
    },
    cancel(reason) {
      dispose();
      return reader.cancel(reason);
    },
  });
  const wrapped = new Response(stream, {
    headers: response.headers,
    status: response.status,
    statusText: response.statusText,
  });
  for (const field of ['url', 'redirected', 'type'] as const)
    Object.defineProperty(wrapped, field, { value: response[field] });
  return wrapped;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function problemFromBody(body: string, status: number): ApiError {
  let payload: { error?: { code?: unknown; message?: unknown; details?: unknown } } | null;
  try {
    payload = JSON.parse(body);
  } catch {
    payload = null;
  }
  const issue = payload?.error;
  if (typeof issue?.code === 'string' && issue.code.trim()) {
    const message = text(issue.message) ?? `HTTP ${status}`;
    const retryable = status >= 500 && !outcomeUnknown(issue.code);
    return new ApiError(status, issue.code, message, message, retryable, issue.details);
  }
  // Framework/proxy replies aren't typed Wish failures. Do not infer an operation
  // from the status or echo arbitrary HTML, JSON, request URLs or credentials.
  return new ApiError(status, 'http', `HTTP ${status}`, '', status >= 500);
}

/** Same HTTP envelope for streamed resources that use apiFetch instead of request. */
export async function readApiError(response: Response): Promise<ApiError> {
  return problemFromBody(await response.text(), response.status);
}

// The local bridge can briefly reject a new channel while closing the previous page.
// Keep all attempts inside the original deadline, credentials and pairing epoch.
async function readThroughGateway(url: URL, init: RequestInit, signal: AbortSignal) {
  for (const ms of [200, 700]) {
    const response = await fetch(url, init);
    signal.throwIfAborted();
    if (![502, 503, 504].includes(response.status)) return response;
    const error = await readApiError(response);
    signal.throwIfAborted();
    if (error.code !== 'http' || response.headers.has('retry-after')) throw error;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(finish, ms);
      function finish() {
        clearTimeout(timer);
        signal.removeEventListener('abort', finish);
        resolve();
      }
      signal.addEventListener('abort', finish, { once: true });
    });
    signal.throwIfAborted();
  }
  return fetch(url, init);
}

// Resolves to parsed JSON (raw server data), text, or null for 204.
async function request(
  method: string,
  target: string,
  { body, query, signal, headers, raw, timeoutMs, retryGateway }: RequestOptions = {},
): Promise<any> {
  const url = new URL(target);
  if (!isManagementUrl(url) || (url.href === absUrl('/version') && method !== 'GET'))
    throw new PairingError('mismatch');
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
  }
  const epoch = pairedSignal();
  const requestHeaders = managementHeaders(headers);
  if (body !== undefined && !raw) requestHeaders.set('content-type', 'application/json');

  // A request that can never settle (sleep/wake, a proxy black hole) would
  // pin every busy flag behind it forever, so every call carries the
  // configured timeout alongside the caller's signal. A timeout surfaces as
  // a retryable network error; a caller abort stays a plain AbortError.
  const cancellation = createAbortScope(
    [epoch, signal].filter((s): s is AbortSignal => !!s),
    timeoutMs ?? cfg.api.requestTimeoutMs,
  );
  try {
    const delay = method === 'GET' && foregroundReadDelay(cancellation.signal);
    if (delay) await delay;
    cancellation.signal.throwIfAborted();
    const init: RequestInit = {
      method,
      redirect: 'error',
      cache: target === absUrl('/version') ? 'no-store' : undefined,
      headers: requestHeaders,
      signal: cancellation.signal,
      body: raw ? (body as BodyInit) : body !== undefined ? JSON.stringify(body) : undefined,
    };
    const response =
      retryGateway && method === 'GET' && body === undefined
        ? await readThroughGateway(url, init, cancellation.signal)
        : await fetch(url, init);
    cancellation.signal.throwIfAborted();
    if (!response.ok) {
      const error = await readApiError(response);
      cancellation.signal.throwIfAborted();
      if (error.code === CONTRACT_MISMATCH && response.status === 409) throw managementRefused(epoch, error.details);
      throw error;
    }
    if (response.status === 204) return null;
    const contentType = response.headers.get('content-type') || '';
    const result = await (contentType.includes('json') ? response.json() : response.text());
    cancellation.signal.throwIfAborted();
    return result;
  } catch (error: unknown) {
    if (cancellation.timedOut) throw new ApiError(0, 'web.timeout', 'The request timed out', '', true);
    if (error instanceof PairingError) throw error;
    if (cancellation.signal.aborted) throw cancellation.signal.reason ?? error;
    if (error instanceof ApiError || (error instanceof Error && error.name === 'AbortError')) throw error;
    throw new ApiError(0, 'web.network', 'Could not reach the service', '', true);
  } finally {
    cancellation.dispose();
  }
}
