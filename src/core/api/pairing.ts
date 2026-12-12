// The management contract is independent of the application version/build ID.
import { readonly, shallowRef } from 'vue';
import { tr } from '../i18n/tr.ts';
import { createAbortScope } from '../util/abortScope.ts';

export const API_CONTRACT = 5;
export const CONTRACT_HEADER = 'X-Wish-Api-Contract';
export const CONTRACT_MISMATCH = 'client.api_contract_mismatch';

export type PairingFailure = 'mismatch' | 'unauthorized' | 'network' | 'identity';
export class PairingError extends Error {
  readonly kind: PairingFailure;
  readonly serverContract?: number;
  constructor(kind: PairingFailure, serverContract?: number) {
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
    this.kind = kind;
    this.serverContract = serverContract;
  }
}

// Optional additions are scoped to the authenticated connection, not a global server version.
const automaticMedia = new WeakSet<AbortSignal>();
export function mediaNegotiated() {
  return automaticMedia.has(generation.signal);
}
export function rememberAutomaticMedia(signal: AbortSignal) {
  automaticMedia.add(signal);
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
    if (value !== API_CONTRACT) throw new PairingError('mismatch', parsedContract(value));
    if (signal && identity.auto_perceive === true) rememberAutomaticMedia(signal);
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
  | { status: 'unmanaged' | 'pending' | 'ready' | 'signed-out' }
  | { status: 'blocked' | 'error' | 'locked'; error: PairingError };
const state = shallowRef<PairingState>({ status: 'unmanaged' });
export const pairing = readonly(state);
let generation = new AbortController();
function invalidate(status: 'pending' | 'signed-out') {
  generation.abort();
  generation = new AbortController();
  state.value = { status };
  return generation.signal;
}
export const beginPairing = () => invalidate('pending');
export const signOutPairing = () => invalidate('signed-out');

export function approvePairing(signal: AbortSignal) {
  signal.throwIfAborted();
  if (signal !== generation.signal) return;
  state.value = { status: 'ready' };
}

export function rejectPairing(signal: AbortSignal, error: PairingError) {
  if (signal !== generation.signal || signal.aborted) return;
  generation.abort();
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
