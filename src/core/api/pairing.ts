// The management contract is independent of the application version/build ID.
import { readonly, shallowRef } from 'vue';
import { tr } from '../i18n/tr.ts';
import { createAbortScope } from '../util/abortScope.ts';

export const API_CONTRACT = 1;
export const CONTRACT_HEADER = 'X-Wish-Api-Contract';
export const MANAGEMENT_PREFIX = `/v${API_CONTRACT}`;
export const CONTRACT_MISMATCH = 'client.api_contract_mismatch';

export type PairingFailure = 'mismatch' | 'unauthorized' | 'network' | 'identity';
export class PairingError extends Error {
  constructor(
    readonly kind: PairingFailure,
    readonly serverContract?: number,
  ) {
    super(
      kind === 'mismatch'
        ? tr(
            '网页或 Wish 应用与服务器版本不配套。请更新网页或应用，或选择配套的 Wish 服务器。',
            'This Wish web page or app and the server are incompatible. Update the page or app, or select a matching Wish server.',
          )
        : kind === 'unauthorized'
          ? tr(
              '服务器未接受当前凭据。请检查访问令牌。',
              'The server refused these credentials. Check the access token.',
            )
          : kind === 'network'
            ? tr(
                '无法连接到 Wish 服务器，请检查网络和服务器状态。',
                'Could not reach the Wish server. Check your network and the server.',
              )
            : tr(
                '此地址没有返回可验证的 Wish 连接信息。',
                'This address did not return verifiable Wish connection information.',
              ),
    );
    this.name = 'PairingError';
  }
}

export async function probePairing(base: string, token: string, signal?: AbortSignal) {
  const scope = createAbortScope(signal ? [signal] : [], 10_000);
  try {
    scope.signal.throwIfAborted();
    const headers: Record<string, string> = { [CONTRACT_HEADER]: String(API_CONTRACT) };
    if (token) headers.authorization = `Bearer ${token}`;
    const response = await fetch(new URL(`${base}/version`, globalThis.location?.href), {
      headers,
      signal: scope.signal,
      cache: 'no-store',
      redirect: 'error',
    });
    if (response.status === 401 || response.status === 403) throw new PairingError('unauthorized');
    if (response.status >= 500) throw new PairingError('network');
    const identity = await response.json().catch(() => null);
    scope.signal.throwIfAborted();
    const value = identity?.api_contract;
    const parsedContract = (value: unknown) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
    if (response.status === 409 && identity?.error?.code === CONTRACT_MISMATCH)
      throw new PairingError('mismatch', parsedContract(value) ?? parsedContract(identity.error?.details?.expected));
    if (!response.ok || identity?.name !== 'wish') throw new PairingError('identity');
    if (value !== API_CONTRACT || identity.session_custom_instructions !== true)
      throw new PairingError('mismatch', parsedContract(value));
    return identity;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error instanceof PairingError) throw error;
    throw new PairingError('network');
  } finally {
    scope.dispose();
  }
}

type PairingState =
  | { status: 'unmanaged' | 'pending' | 'paused' | 'ready' | 'signed-out' }
  | { status: 'blocked' | 'error' | 'locked'; error: PairingError };
const state = shallowRef<PairingState>({ status: 'unmanaged' });
export const pairing = readonly(state);
let generation = new AbortController();
let active: { base: string; token: string } | undefined;
let streamProbe: Promise<unknown> | undefined;

function invalidate(status: 'pending' | 'paused' | 'signed-out') {
  generation.abort();
  generation = new AbortController();
  active = undefined;
  streamProbe = undefined;
  state.value = { status };
  return generation.signal;
}
export const beginPairing = () => invalidate('pending');
export const pausePairing = () => invalidate('paused');
export const signOutPairing = () => invalidate('signed-out');

export function approvePairing(signal: AbortSignal, base: string, token: string) {
  signal.throwIfAborted();
  if (signal !== generation.signal) return;
  active = { base, token };
  state.value = { status: 'ready' };
}

export function rejectPairing(signal: AbortSignal, error: PairingError) {
  if (signal !== generation.signal || signal.aborted) return;
  generation.abort();
  active = undefined;
  streamProbe = undefined;
  state.value = {
    status: error.kind === 'unauthorized' ? 'locked' : error.kind === 'network' ? 'error' : 'blocked',
    error,
  };
}

/** Business is admitted only by the active generation, never queued until a later grant. */
export function pairedSignal(): AbortSignal | undefined {
  // The DOM-free API client may also be used without a shell/connection manager.
  if (state.value.status === 'unmanaged') return undefined;
  if (state.value.status === 'ready') return generation.signal;
  if (state.value.status === 'blocked') throw state.value.error;
  throw new DOMException('Connection is not paired', 'AbortError');
}

/** An SSE timer can reconnect independently of visibility/online events. Re-probe its generation. */
export async function verifyStreamReconnect(signal?: AbortSignal) {
  if (!signal || signal.aborted || signal !== generation.signal || !active) return;
  if (!streamProbe) {
    const check = probePairing(active.base, active.token, signal).catch((error: unknown) => {
      if (error instanceof PairingError && error.kind !== 'network') rejectPairing(signal, error);
      throw error;
    });
    streamProbe = check;
    void check
      .finally(() => {
        if (streamProbe === check) streamProbe = undefined;
      })
      .catch(() => {});
  }
  await streamProbe;
}
