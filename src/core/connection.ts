import { isNativeApp, nativeHttp, nativeSession, nativeLogout } from '../platform/native.ts';
import { createAbortScope } from './util/abortScope.ts';
// Which Wish server this browser talks to. By default it is the server that
// served the page, reached through its /api proxy, which adds the access token
// itself. Connecting to another server stores its address and token here, and
// requests then go to it directly. Saved accounts survive sign-out.
import { tryPlatform } from '../platform/index.ts';
import { cfg } from './config.ts';
import { getConnectionScope, setAccessToken, setBaseUrl } from './api/client.ts';
import {
  savedAccounts,
  hostPinKey,
  activeAccountKey,
  updateAccount,
  rememberAccount,
  type AccountLogin,
} from './connectionAccounts.ts';
import {
  approvePairing,
  beginPairing,
  PairingError,
  pairedSignal,
  probePairing,
  rejectPairing,
  signOutPairing,
} from './api/pairing.ts';
import { suspendCached } from './util/responseCache.ts';
import { tr } from './i18n/tr.ts';

type Connection = { baseUrl: string; token: string };
const CONNECTION = 'connection';
const SIGNED_OUT = 'connection.signedOut';
const LAST_ADDRESS = 'connection.lastAddress';
const storage = () => tryPlatform('storage');

function read(): Connection | null {
  try {
    const value = JSON.parse(storage()?.get(CONNECTION) || 'null');
    return value && typeof value.baseUrl === 'string'
      ? { baseUrl: value.baseUrl, token: String(value.token ?? '') }
      : null;
  } catch {
    return null;
  }
}

let sshCapability: Promise<boolean> | undefined;
export function isDeviceSshClient() {
  if (isNativeApp()) return Promise.resolve(true);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname)) return Promise.resolve(false);
  return (sshCapability ??= fetch('/ssh/status', { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    .then(
      async (response) =>
        response.ok &&
        response.headers.get('content-type')?.includes('application/json') === true &&
        (await response.json()).enabled === true,
    )
    .catch(() => false));
}

type SshRestore = (signal: AbortSignal, resumeBase?: string) => Promise<string>;
// A different tab can switch accounts while this tab is asleep. Only an actual
// selection change needs fresh account-scoped state, not an ordinary resume.
const savedSelection = () => [storage()?.get(activeAccountKey), storage()?.get(CONNECTION)];
let admittedSelection: ReturnType<typeof savedSelection> | undefined;
export const accountSelectionChanged = () => {
  const current = savedSelection();
  return admittedSelection?.some((value, i) => value !== current[i]) ?? false;
};
let verifiedNativeBase: string | undefined;
type ResolvedConnection = Connection & { scope?: string };
async function resolveConnection(
  restoreSsh: SshRestore | undefined,
  signal: AbortSignal,
): Promise<ResolvedConnection | null> {
  const saved = read();
  const account = savedAccounts().find((a) => a.id === storage()?.get(activeAccountKey));
  const token = saved?.token || '';
  if (isNativeApp()) {
    const ssh = storage()?.get('ssh.connected') === '1';
    const session = await nativeSession();
    signal.throwIfAborted();
    // Cold start (including a WebView process restore) binds the saved account
    // explicitly. An in-memory bridge may belong to an interrupted sign-in.
    let base = session && session === verifiedNativeBase ? session : undefined;
    if (!base && ssh && restoreSsh) base = await restoreSsh(signal);
    else if (!base && !ssh && saved && saved.baseUrl !== cfg.api.baseUrl)
      base = await nativeHttp(saved.baseUrl, signal);
    signal.throwIfAborted();
    if (!base) {
      if (ssh || saved) throw new PairingError('network');
      storage()?.set(SIGNED_OUT, '1');
      return null;
    }
    // The loopback capability changes on login. Never use it as a persisted cache key.
    const identity = storage()?.get('ssh.address') || '';
    const scope = ssh
      ? 'ssh:' + identity + ':' + (storage()?.get('ssh.apiPort') || '9780')
      : (saved?.baseUrl ?? cfg.api.baseUrl);
    return { baseUrl: base, token, scope: account?.scope ?? scope };
  }
  // A device switched to SSH mode must not resume a saved direct HTTP connection.
  if (saved && saved.baseUrl !== cfg.api.baseUrl && (await isDeviceSshClient())) {
    signal.throwIfAborted();
    storage()?.remove(CONNECTION);
    storage()?.remove('wish.providerGate.ready');
    storage()?.remove(activeAccountKey);
    storage()?.set(SIGNED_OUT, '1');
    return null;
  }
  return { baseUrl: saved?.baseUrl ?? cfg.api.baseUrl, token, scope: account?.scope };
}

// A broken SSH tunnel can be reattached to the same pinned host and loopback capability.
// This does not select a new server or revoke the working UI's admission.
export async function repairSshTransport(restore: SshRestore) {
  const signal = pairedSignal();
  const base = verifiedNativeBase;
  if (!signal || !base || storage()?.get('ssh.connected') !== '1') return;
  if ((await restore(signal, base)) !== base) throw new PairingError('identity');
  signal.throwIfAborted();
}

let applying: Promise<void> | undefined;
export function applyConnection(restoreSsh?: SshRestore) {
  if (applying) return applying;
  const signal = beginPairing();
  const operation = (async () => {
    if (isSignedOut()) {
      if (isNativeApp()) storage()?.remove('ssh.connected');
      signOutPairing();
      return;
    }
    try {
      const target = await resolveConnection(restoreSsh, signal);
      signal.throwIfAborted();
      if (!target) {
        signOutPairing();
        return;
      }
      try {
        await probePairing(target.baseUrl, target.token, signal);
      } catch (error) {
        if (
          !(error instanceof PairingError) ||
          error.kind !== 'network' ||
          !restoreSsh ||
          !isNativeApp() ||
          storage()?.get('ssh.connected') !== '1'
        )
          throw error;
        const base = await restoreSsh(signal, target.baseUrl);
        signal.throwIfAborted();
        if (!base) throw new PairingError('network');
        await probePairing(base, target.token, signal);
        target.baseUrl = base;
      }
      signal.throwIfAborted();
      setBaseUrl(target.baseUrl, target.scope);
      setAccessToken(target.token);
      if (isNativeApp()) verifiedNativeBase = target.baseUrl;
      admittedSelection = savedSelection();
      approvePairing(signal);
    } catch (error) {
      if (!signal.aborted) rejectPairing(signal, error instanceof PairingError ? error : new PairingError('network'));
    }
  })();
  applying = operation;
  // Bound the whole startup, including native bridge calls that do not observe cancellation.
  const deadline = setTimeout(() => {
    if (applying !== operation) return;
    applying = undefined;
    rejectPairing(signal, new PairingError('network'));
  }, 45_000);
  void operation.finally(() => {
    clearTimeout(deadline);
    if (applying === operation) applying = undefined;
  });
  return operation;
}

export const isSignedOut = () => storage()?.get(SIGNED_OUT) === '1';
/** The address last connected to, to fill the sign-in form again. */
export const lastAddress = () => storage()?.get(LAST_ADDRESS) ?? '';
/** Host of the server in use, for labels. */
export function serverName() {
  const saved = read();
  try {
    if (storage()?.get('ssh.connected') === '1') {
      const address = storage()?.get('ssh.address') || '';
      return new URL(address.includes('://') ? address : 'ssh://' + address).host;
    }
    return saved ? new URL(saved.baseUrl).host : globalThis.location.host;
  } catch {
    return globalThis.location.host;
  }
}

/** The API base for what the user typed: an origin, optionally with a path; empty means this page's server. */
export function apiBaseFor(address: string) {
  const text = address.trim();
  if (!text) return cfg.api.baseUrl;
  const url = new URL(
    /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${isNativeApp() ? 'http:' : location.protocol}//${text}`,
  );
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
  const path = url.pathname.replace(/\/+$/, '');
  return url.origin + (path.endsWith('/api') ? path : `${path}/api`);
}

const loopback = (host: string) => ['localhost', '127.0.0.1', '[::1]'].includes(host);

/** Clearing local preferences is not signing out: returns a function that restores the connection. */
export function keepConnection() {
  const store = storage();
  const keys =
    store?.keys().filter((key) => key === CONNECTION || key.startsWith('connection.') || key.startsWith('ssh.')) ?? [];
  const saved = keys.map((key) => [key, store?.get(key)] as const);
  return () => {
    for (const [key, value] of saved) if (value != null) store?.set(key, value);
  };
}

/** Probe a candidate using its own credentials, before committing any selection. */
async function checkConnection(address: string, token: string, signal: AbortSignal, nativeSshBase?: string) {
  let apiBase: string;
  try {
    apiBase = apiBaseFor(address);
  } catch {
    throw new Error(tr('请输入有效的服务器地址。', 'Enter a valid server address.'));
  }
  if (isNativeApp()) {
    const session = address.trim() ? await nativeHttp(apiBase, signal) : nativeSshBase;
    if (!session) throw new PairingError('network');
    apiBase = session;
  }
  const target = new URL(apiBase, location.href);
  if (location.protocol === 'https:' && target.protocol === 'http:' && !loopback(target.hostname)) {
    throw new Error(
      tr(
        '此网页通过 HTTPS 打开。请使用 HTTPS 服务器地址。',
        'This page was opened over HTTPS. Use an HTTPS server address.',
      ),
    );
  }
  await probePairing(target.href.replace(/\/+$/, ''), token, signal);
}

/** Only the newest candidate can commit selection and reload the app. */
let candidate: AbortController | undefined;
export async function connect(
  address: string,
  token: string,
  name = '',
  existingId?: string,
  signal?: AbortSignal,
  ssh?: AccountLogin,
  nativeSshBase?: string,
) {
  candidate?.abort();
  const attempt = (candidate = new AbortController());
  const scope = createAbortScope(signal ? [attempt.signal, signal] : [attempt.signal]);
  let resumeCache: (() => void) | undefined;
  try {
    await checkConnection(address, token, scope.signal, nativeSshBase);
    resumeCache = await suspendCached();
    scope.signal.throwIfAborted();
    const baseUrl = apiBaseFor(address);
    const store = storage();
    const login = ssh ?? httpAccount(baseUrl, token);
    if (ssh) {
      store?.set(hostPinKey(ssh.address), ssh.fingerprint);
      store?.set('ssh.address', ssh.address);
      if (isNativeApp()) store?.set('ssh.apiPort', String(ssh.apiPort));
      store?.set('ssh.identity', ssh.identity);
      store?.set('ssh.connected', '1');
    } else store?.remove('ssh.connected');
    if (existingId) {
      updateAccount(existingId, login, name);
      store?.set(activeAccountKey, existingId);
    } else rememberAccount(login, name);
    if (baseUrl === cfg.api.baseUrl && !token) store?.remove(CONNECTION);
    else store?.set(CONNECTION, JSON.stringify({ baseUrl, token }));
    store?.set(LAST_ADDRESS, address.trim());
    store?.remove(SIGNED_OUT);
    location.replace(location.pathname + location.search);
  } catch (cause) {
    resumeCache?.();
    throw cause;
  } finally {
    scope.dispose();
    if (candidate === attempt) candidate = undefined;
  }
}

function accountLogin(baseUrl: string, token: string): AccountLogin {
  const store = storage();
  if (store?.get('ssh.connected') === '1') {
    const address = store.get('ssh.address') || '';
    return sshAccount(address, token);
  }
  return httpAccount(baseUrl, token);
}

export function httpAccount(baseUrl: string, token: string): AccountLogin {
  return {
    method: 'http',
    address: baseUrl === cfg.api.baseUrl ? '' : baseUrl,
    token,
    identity: '',
    apiPort: 0,
    fingerprint: '',
  };
}

function sshAccount(address: string, token: string): AccountLogin {
  const store = storage();
  return {
    method: 'ssh',
    address,
    token,
    identity: store?.get('ssh.identity') || '',
    apiPort: Number(store?.get('ssh.apiPort') || 9780),
    fingerprint: store?.get(hostPinKey(address)) || '',
  };
}

export function loginAccounts() {
  const store = storage();
  if (isSignedOut() && store && store.get('connection.accounts') === null) {
    const last = store.get(LAST_ADDRESS);
    const sshAddress = store.get('ssh.address');
    if (last !== null) {
      const saved = read();
      const login =
        !last && sshAddress
          ? sshAccount(sshAddress, saved?.token || '')
          : accountLogin(apiBaseFor(last), saved?.token || '');
      rememberAccount(login, '');
      store.remove(activeAccountKey);
    }
  }
  return savedAccounts();
}

export async function disconnectBrowserSsh() {
  await fetch('/ssh/logout', {
    signal: AbortSignal.timeout(1500),
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  }).catch(() => {});
}

/** Disconnect the transport while preserving this account and its on-device cache. */
export async function signOut() {
  applying = undefined;
  verifiedNativeBase = undefined;
  candidate?.abort();
  signOutPairing();
  const store = storage();
  if (!isSignedOut() && !store?.get(activeAccountKey)) {
    const saved = read();
    rememberAccount(accountLogin(saved?.baseUrl ?? cfg.api.baseUrl, saved?.token || ''), '', getConnectionScope());
  }
  const resumeCache = await suspendCached();
  try {
    store?.set(SIGNED_OUT, '1');
    store?.remove(activeAccountKey);
    store?.remove(CONNECTION);
    if (isNativeApp()) {
      store?.remove('ssh.connected');
      await nativeLogout();
    } else if (store?.get('ssh.connected') === '1') {
      await disconnectBrowserSsh();
      store.remove('ssh.connected');
    }
    store?.remove('wish.providerGate.ready');
    location.replace(location.pathname + location.search);
  } catch (cause) {
    resumeCache();
    throw cause;
  }
}
