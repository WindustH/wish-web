// SSE client over fetch (EventSource cannot send Last-Event-ID reliably
// across proxies and gives no status codes). Features: automatic reconnect
// with exponential backoff + jitter, heartbeat timeout detection (ANY
// received bytes — frames, partial frames or comment keepalives — count as
// liveness), Last-Event-ID resume, connect timeout, and terminal handling
// of 401/403/404/410 (auth failure / resource gone) which must NOT loop.
// DOM-free: fetch/AbortController only; callers pass an absolute URL in
// non-browser hosts (see client.js absUrl()).
import { cfg } from '../config.ts';
import { apiFetch } from './client.ts';
import { pairedSignal, PairingError, verifyStreamReconnect } from './pairing.ts';
import { createAbortScope } from '../util/abortScope.ts';

const GONE_STATUSES = new Set([404, 410]); // resource no longer exists
const DENIED_STATUSES = new Set([401, 403]); // auth failure — never retried
const MAX_FRAME_CHARS = 16 * 1024 * 1024;

export type SseState = 'connecting' | 'open' | 'reconnecting' | 'gone' | 'denied' | 'disabled' | 'closed';
export type SseError = Error & { status?: number; internal?: boolean };
/** A reason this client handles itself — a silent stream, a connect that timed out, a stream
 *  that ended or overran a frame — rather than a failure the reader has to be told about. The
 *  connection keeps reconnecting underneath; callers can tell it apart by `internal`. */
export class SseInternalError extends Error {
  readonly internal = true;
  constructor(message: string) {
    super(message);
    this.name = 'SseInternalError';
  }
}
export interface SseStateEvent {
  state: SseState;
  attempt: number;
  err?: SseError;
  lastEventId: string;
}
export interface SseFrame {
  event: string;
  id: string;
  data: string;
  retry: number;
}
export interface SseOptions {
  url: string;
  onFrame?: (frame: SseFrame) => void;
  onState?: (event: SseStateEvent) => void;
  connectTimeoutMs?: number;
  headers?: Record<string, string>;
  paused?: boolean;
}
export type SseConnection = ReturnType<typeof createSse>;

export function createSse({ url, onFrame, onState, connectTimeoutMs, headers: extraHeaders, paused }: SseOptions) {
  const stateListeners = new Set<(event: SseStateEvent) => void>();
  if (onState) stateListeners.add(onState); // constructor-level listener
  let lastEventId = '';
  let previousEpoch: AbortSignal | undefined;
  let attempt = 0;
  let aborted = false; // user-initiated close
  let terminal = false; // gone/denied — never reconnect
  let controller: AbortController | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  // The reason this client last aborted with. Engines differ on whether a body read errors
  // with the abort reason or with a bare AbortError of their own; either way, the cause was ours.
  let internalAbort: SseInternalError | null = null;

  const emitState = (s: SseState, err?: SseError) => {
    for (const fn of stateListeners) fn({ state: s, attempt, err, lastEventId });
  };

  function clearTimers() {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    clearTimeout(heartbeatTimer);
    heartbeatTimer = undefined;
    clearTimeout(connectTimer);
    connectTimer = undefined;
  }

  function scheduleReconnect(err: SseError) {
    clearTimers();
    if (aborted || terminal) return;
    const base = Math.min(cfg.sse.reconnectBaseMs * 2 ** attempt, cfg.sse.reconnectMaxMs);
    const delay = base / 2 + Math.random() * (base / 2);
    attempt += 1;
    reconnectTimer = setTimeout(connect, delay);
    emitState('reconnecting', err);
  }

  // Liveness = any bytes within heartbeatTimeoutMs. Comment keepalives
  // (": ping") parse to no frame but DO reset this timer (task 3).
  function armHeartbeat() {
    if (aborted || terminal) return;
    clearTimeout(heartbeatTimer);
    heartbeatTimer = setTimeout(() => {
      internalAbort = new SseInternalError('heartbeat timeout');
      controller?.abort(internalAbort);
    }, cfg.sse.heartbeatTimeoutMs);
  }

  async function connect() {
    if (aborted || terminal) return;
    internalAbort = null;
    const active = (controller = new AbortController());
    const current = () => controller === active;
    let scope: ReturnType<typeof createAbortScope> | undefined;
    let epoch: AbortSignal | undefined;
    emitState(attempt ? 'reconnecting' : 'connecting');
    if (!current()) return;
    // Connect timeout: headers must arrive within this window or we abort
    // and retry (covers black-holed connections, not just refused ones).
    const connectDeadline = connectTimeoutMs ?? cfg.sse.connectTimeoutMs;
    connectTimer = setTimeout(() => {
      internalAbort = new SseInternalError('connect timeout');
      active.abort(internalAbort);
    }, connectDeadline);
    try {
      epoch = pairedSignal();
      if (epoch !== previousEpoch) lastEventId = '';
      previousEpoch = epoch;
      const headers: Record<string, string> = { accept: 'text/event-stream', ...(extraHeaders || {}) };
      if (lastEventId) headers['last-event-id'] = lastEventId;
      scope = createAbortScope(epoch ? [epoch, active.signal] : [active.signal]);
      const signal = scope.signal;
      if (attempt) await verifyStreamReconnect(epoch);
      signal.throwIfAborted();
      const res = await apiFetch(url, { headers, signal });
      if (!current() || signal.aborted) {
        void res.body?.cancel().catch(() => {});
        return;
      }
      if (GONE_STATUSES.has(res.status) || DENIED_STATUSES.has(res.status)) {
        // The stream resource is gone (404/410) or auth failed (401/403).
        // Reconnecting forever would be dishonest — surface the terminal
        // state ('gone' vs 'denied') and stop.
        terminal = true;
        const state = DENIED_STATUSES.has(res.status) ? 'denied' : 'gone';
        emitState(state, Object.assign(new Error(`SSE ${res.status}`), { status: res.status }));
        return;
      }
      if (res.status === 409) {
        const problem = await res.json().catch(() => null);
        if (!current()) return;
        if (problem?.error?.code === 'run_not_streaming' || problem?.title === 'run_not_streaming') {
          terminal = true;
          emitState('disabled');
          return;
        }
      }
      if (!res.ok || !res.body || (epoch && !res.headers.get('content-type')?.includes('text/event-stream')))
        throw Object.assign(new Error(`SSE ${res.status}`), { status: res.status });
      clearTimeout(connectTimer);
      emitState('open');
      if (!current()) return;
      armHeartbeat();

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      const splitter = createFrameSplitter();

      while (true) {
        const { done, value } = await reader.read();
        if (done || !current() || signal.aborted) break;
        attempt = 0;
        armHeartbeat(); // bytes = alive (frames, partials, comments)
        for (const frame of splitter.push(dec.decode(value, { stream: true }))) {
          if (!current() || signal.aborted) break;
          if (frame.id) lastEventId = frame.id;
          onFrame?.(frame);
        }
        if (!current()) {
          reader.cancel().catch(() => {});
          return;
        }
      }
      if (!current() || signal.aborted) return;
      // Server closed the stream cleanly: reconnect (durable tails end).
      scheduleReconnect(new SseInternalError('stream ended'));
    } catch (err) {
      if (!current() || terminal) return;
      if (err instanceof PairingError && err.kind !== 'network') {
        terminal = true;
        lastEventId = '';
        return;
      }
      if (epoch?.aborted || (!scope && err instanceof Error && err.name === 'AbortError')) return;
      scheduleReconnect((internalAbort ?? err) as SseError);
    } finally {
      active.abort();
      scope?.dispose();
      if (current()) clearTimeout(connectTimer);
    }
  }

  function pause() {
    clearTimers();
    const active = controller;
    controller = null;
    active?.abort();
  }

  if (!paused) void connect();

  return {
    onState(fn: (event: SseStateEvent) => void) {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    close() {
      aborted = true;
      pause();
      emitState('closed');
    },
    pause,
    reconnectNow() {
      if (aborted || terminal) return;
      pause();
      attempt = 0;
      void connect();
    },
    getLastEventId: () => lastEventId,
    isTerminal: () => terminal,
  };
}

/** Turns a byte stream's decoded text into frames, holding what a chunk cannot settle yet.
 *  CRLF may be split across chunks: a lone trailing CR is ambiguous, so it waits for the next
 *  chunk to say whether it is one line break or the first half of two (a frame boundary). */
export interface SseFrameSplitter {
  push(text: string): SseFrame[];
}

export function createFrameSplitter(): SseFrameSplitter {
  let pending = '';
  let trailingCr = false;
  let trailingNewline = false;
  function append(fragment: string) {
    if (pending.length + fragment.length > MAX_FRAME_CHARS) throw new SseInternalError('SSE frame exceeded 16MiB');
    pending += fragment;
  }
  return {
    push(text) {
      // Only these two characters can change how the next chunk is framed.
      if (trailingCr) text = '\r' + text;
      trailingCr = text.endsWith('\r');
      if (trailingCr) text = text.slice(0, -1);
      text = text.replace(/\r\n?/g, '\n');
      if (trailingNewline) text = '\n' + text;

      const frames: SseFrame[] = [];
      let start = 0;
      let boundary: number;
      while ((boundary = text.indexOf('\n\n', start)) !== -1) {
        append(text.slice(start, boundary));
        const frame = parseFrame(pending);
        if (frame) frames.push(frame);
        pending = '';
        start = boundary + 2;
      }
      const tail = text.slice(start);
      trailingNewline = tail.endsWith('\n');
      append(trailingNewline ? tail.slice(0, -1) : tail);
      return frames;
    },
  };
}

function parseFrame(chunk: string): SseFrame | null {
  let event = 'message',
    dataLines: string[] = [],
    id = '',
    retry = 0,
    sawData = false;
  for (const line of chunk.split('\n')) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value;
    else if (field === 'data') {
      dataLines.push(value);
      sawData = true;
    } else if (field === 'id') id = value;
    else if (field === 'retry') retry = Number(value) || 0;
  }
  if (!sawData && event === 'message' && !id) return null; // keepalive
  return { event, id, data: dataLines.join('\n'), retry };
}
