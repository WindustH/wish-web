import { pairedSignal } from './pairing.ts';
import { absUrl, post } from './client.ts';

export async function browserSocket(session: string, signal: AbortSignal) {
  const epoch = pairedSignal();
  const path = `/sessions/${encodeURIComponent(session)}/browser`;
  const { ticket }: { ticket: string } = await post(`${path}/connect?target=client`, {}, { signal });
  signal.throwIfAborted();
  epoch?.throwIfAborted();
  const url = new URL(absUrl(`${path}/socket`));
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('ticket', ticket);
  return pairedWebSocket(url, epoch);
}

/** The short-lived ticket authorizes establishment, not reuse after a pairing change. */
export function pairedWebSocket(url: URL, epoch?: AbortSignal) {
  epoch?.throwIfAborted();
  const socket = new WebSocket(url);
  const stop = () => socket.close();
  epoch?.addEventListener('abort', stop, { once: true });
  socket.addEventListener('close', () => epoch?.removeEventListener('abort', stop), { once: true });
  return socket;
}
