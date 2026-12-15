// Only the bundled local WebView can call the native transport. Its ephemeral loopback
// address is kept in memory so existing streaming fetch, media and WebSocket clients work.
import { randomUuid } from './uuid.ts';

export const isNativeApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export const isIosDevice = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

type AndroidBrowserBridge = {
  postMessage(data: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
};
let browserMessageId = 0;
const browserPending = new Map<string, (reply: { ok?: boolean; error?: string }) => void>();
let browserBound: AndroidBrowserBridge | null = null;

function androidBrowserBridge(): AndroidBrowserBridge | null {
  const bridge = (window as Window & { wishExternalBrowser?: AndroidBrowserBridge }).wishExternalBrowser ?? null;
  if (bridge && browserBound !== bridge) {
    browserBound = bridge;
    bridge.onmessage = (event) => {
      try {
        const reply = JSON.parse(event.data) as { id?: string; ok?: boolean; error?: string };
        if (!reply.id) return;
        const resolve = browserPending.get(reply.id);
        if (resolve) {
          browserPending.delete(reply.id);
          resolve(reply);
        }
      } catch {
        // Ignore malformed bridge responses.
      }
    };
  }
  return bridge;
}

function sendAndroidBrowser(payload: Record<string, unknown>, timeoutMs = 4000) {
  const bridge = androidBrowserBridge();
  if (!bridge) return null;
  const id = String(++browserMessageId);
  return new Promise<{ ok?: boolean; error?: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      browserPending.delete(id);
      reject(new Error('Browser bridge timed out'));
    }, timeoutMs);
    browserPending.set(id, (reply) => {
      clearTimeout(timer);
      resolve(reply);
    });
    bridge.postMessage(JSON.stringify({ id, ...payload }));
  });
}

function surfaceHexColor(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const value = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : undefined;
}

/** Open a web document outside Wish. An ordinary browser can reserve a tab during the user's click. */
export async function openExternalUrl(address: string, reservedTab?: Window | null) {
  const url = new URL(address);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Expected an HTTP or HTTPS link');
  if (isNativeApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_url', { url: url.href });
  } else if (reservedTab && !reservedTab.closed) {
    reservedTab.location.href = url.href;
  } else {
    window.open(url.href, '_blank', 'noopener,noreferrer');
  }
}

/**
 * Open an OAuth sign-in page. On Android, launch a Custom Tab inside Wish's task stack so OEM
 * power managers keep the loopback callback relay active while the user authenticates.
 */
export async function openAuthUrl(address: string, reservedTab?: Window | null) {
  const url = new URL(address);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Expected an HTTP or HTTPS link');
  if (isNativeApp()) {
    const reply = sendAndroidBrowser({ action: 'open', url: url.href, color: surfaceHexColor() ?? '' });
    if (reply) {
      const result = await reply.catch(() => null);
      if (result?.ok) return;
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_external_url', { url: url.href, inApp: true });
    return;
  }
  await openExternalUrl(url.href, reservedTab);
}

/** Return Wish to the foreground after OAuth completes (Android Custom Tab or desktop window). */
export function returnToNativeApp() {
  if (!isNativeApp()) return;
  const reply = sendAndroidBrowser({ action: 'return' }, 2000);
  if (reply) {
    void reply.catch(() => {});
    return;
  }
  void import('@tauri-apps/api/core').then(({ invoke }) => invoke('focus_main_window')).catch(() => {});
}

export async function stopOAuthCallbackRelay(id?: string) {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('stop_oauth_callback_relay', { id });
}

/** Keep the browser callback available while the native WebView is suspended. */
export async function startOAuthCallbackRelay(
  provider: string,
  kind: 'google' | 'chatgpt',
  authorizationUrl: string,
  authorization: string | undefined,
  apiContract: number,
  signal: AbortSignal,
  onConfirmed: () => void,
) {
  const { Channel, invoke } = await import('@tauri-apps/api/core');
  if (signal.aborted) return;
  const id = randomUuid();
  const started = await invoke<boolean>('start_oauth_callback_relay', {
    id,
    provider,
    kind,
    authorizationUrl,
    authorization,
    apiContract,
    confirmed: new Channel<void>(() => {
      if (!signal.aborted) onConfirmed();
    }),
  });
  if (!started) return;
  const stop = () => {
    void stopOAuthCallbackRelay(id).catch(() => {});
  };
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
}

/** Mobile WebViews may ignore target="_blank". Only install this on the packaged Wish document. */
export function installExternalLinks(onError: (error: unknown) => void) {
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented) return;
    const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
    if (!anchor || anchor.hasAttribute('download') || anchor.target !== '_blank') return;
    if (!['http:', 'https:'].includes(anchor.protocol) || anchor.origin === location.origin) return;
    event.preventDefault();
    void openExternalUrl(anchor.href).catch(onError);
  };
  document.addEventListener('click', click);
  return () => document.removeEventListener('click', click);
}

// Prefer the original tap on mobile browsers. On cold start WKWebView can
// instead grant keyboard focus to a call from the embedding application.
export function focusMobileComposer(editor: HTMLElement) {
  if (isNativeApp() && isIosDevice() && !navigator.userActivation?.isActive) {
    const owner = document.activeElement;
    const controller = new AbortController();
    const focus = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      if (editor.isConnected && document.activeElement === owner && !editor.closest('[inert]'))
        editor.focus({ preventScroll: true });
    };
    window.addEventListener('wish:ios-composer-focus', focus, { signal: controller.signal });
    const timeout = setTimeout(focus, 800);
    controller.signal.addEventListener('abort', () => clearTimeout(timeout));
    void import('@tauri-apps/api/core').then(({ invoke }) => invoke('focus_ios_composer')).catch(focus);
    return;
  }
  editor.focus({ preventScroll: true });
  if (document.activeElement !== editor) return;
  const bridge = (window as Window & { wishKeyboard?: { postMessage(message: string): void } }).wishKeyboard;
  bridge?.postMessage('show');
}

export function androidSystemBars() {
  return (globalThis as typeof globalThis & { wishSystemBars?: { postMessage(colors: string): void } }).wishSystemBars;
}

export async function listenAndroidBack(back: () => void) {
  const { onBackButtonPress } = await import('@tauri-apps/api/app');
  return onBackButtonPress(back);
}

export async function exitNativeApp() {
  const { exit } = await import('@tauri-apps/api/app');
  await exit();
}
export async function nativeSession(): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('native_session');
}
export async function nativeHttp(address: string, signal?: AbortSignal) {
  const { invoke } = await import('@tauri-apps/api/core');
  signal?.throwIfAborted();
  return invoke<string>('native_http', { address });
}
export async function nativeLogout() {
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('native_logout');
}
export async function nativeSshLogin(
  input: { address: string; fingerprint: string; publicKey: string; apiPort: number; resumeBase?: string },
  privateKey?: CryptoKey,
  signal?: AbortSignal,
) {
  const { Channel, invoke } = await import('@tauri-apps/api/core');
  signal?.throwIfAborted();
  const events = new Channel<{ id: string; data: string }>();
  let signingError: unknown;
  events.onmessage = async ({ id, data }) => {
    let signature = '';
    try {
      if (!privateKey) throw new Error('Missing signing key');
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const algorithm = privateKey.algorithm.name === 'ECDSA' ? { name: 'ECDSA', hash: 'SHA-256' } : 'Ed25519';
      const raw = await crypto.subtle.sign(algorithm, privateKey, bytes);
      signature = btoa(String.fromCharCode(...new Uint8Array(raw)));
    } catch (e) {
      signingError = e;
    }
    await invoke('ssh_prove', { id, signature }).catch(() => {});
  };
  try {
    return await invoke<{ fingerprint?: string; ok?: boolean; base?: string }>('ssh_login', { input, events });
  } catch (e) {
    throw new Error(String(signingError || e));
  }
}

export interface DeviceProxySettings {
  url: string;
  backend: boolean;
}
export async function deviceProxySettings(settings?: DeviceProxySettings): Promise<DeviceProxySettings> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('device_proxy_settings', { settings });
}
export async function deviceBrowserProxy(): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('device_browser_proxy');
}

type DownloadBridge = { postMessage(data: string): void; onmessage: ((event: MessageEvent<string>) => void) | null };
const DOWNLOAD_IDLE_MS = 180_000; // Longer than native connect/read limits; never a total transfer deadline.
export type DownloadProgress = (received: number, total: number) => void;
type AndroidDownloadState = {
  active?: {
    id: string;
    progress: DownloadProgress;
    renew: () => void;
    finish: (reply: { location?: string; error?: string }) => void;
  };
};
const downloads = new WeakMap<DownloadBridge, AndroidDownloadState>();
const androidDownloads = () => (window as Window & { wishPackageDownload?: DownloadBridge }).wishPackageDownload;
export const isAndroidApp = () => isNativeApp() && (!!androidDownloads() || /Android/.test(navigator.userAgent));
export async function saveAndroidDownload(
  url: string,
  filename: string,
  kind: 'blob' | 'package',
  progress: DownloadProgress,
): Promise<string | null> {
  const android = androidDownloads();
  if (!android) throw new Error('Android file saving is unavailable');
  // Pass only the session's loopback grant to the host; native also validates the exact grant path.
  const target = new URL(url);
  if (
    target.protocol !== 'http:' ||
    target.hostname !== '127.0.0.1' ||
    !target.port ||
    target.username ||
    target.password ||
    target.hash
  )
    throw new Error('Invalid Android download address');
  let state = downloads.get(android);
  if (!state) {
    const bound: AndroidDownloadState = {};
    state = bound;
    android.onmessage = ({ data }) => {
      try {
        const reply = JSON.parse(data);
        const active = bound.active;
        if (!active || reply?.id !== active.id) return;
        if (typeof reply.error === 'string' && reply.error) active.finish({ error: reply.error });
        else if (typeof reply.location === 'string' && reply.location) active.finish({ location: reply.location });
        else if (reply.cancelled === true) active.finish({});
        else if (reply.progress === true) {
          active.renew();
          if (Number.isSafeInteger(reply.received) && reply.received >= 0)
            active.progress(reply.received, Number.isSafeInteger(reply.total) ? reply.total : -1);
        }
      } catch {
        // Ignore malformed and stale messages; the idle watchdog will release this attempt.
      }
    };
    downloads.set(android, bound);
  }
  const bound = state;
  if (bound.active) throw new Error('Another file download is in progress');
  return new Promise((resolve, reject) => {
    const id = randomUuid();
    let timer: ReturnType<typeof setTimeout> | undefined;
    function release() {
      if (bound.active?.id !== id) return false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', renew);
      bound.active = undefined;
      return true;
    }
    function finish(reply: { location?: string; error?: string }) {
      if (!release()) return;
      if (reply.error) reject(new Error(reply.error));
      else resolve(reply.location ?? null);
    }
    function expired() {
      if (!document.hidden) {
        finish({ error: 'Android stopped reporting download progress. Check Downloads before trying again.' });
      }
    }
    function renew() {
      clearTimeout(timer);
      // While the WebView is backgrounded (e.g. the system picker), replies may be queued.
      if (!document.hidden) timer = setTimeout(expired, DOWNLOAD_IDLE_MS);
    }
    bound.active = { id, renew, finish, progress };
    document.addEventListener('visibilitychange', renew);
    renew();
    try {
      android.postMessage(JSON.stringify({ id, url, filename, kind }));
    } catch (cause) {
      if (release()) reject(cause);
    }
  });
}
export function saveNativePackage(url: string, filename: string, progress: DownloadProgress): Promise<string | null> {
  if (isAndroidApp()) return saveAndroidDownload(url, filename, 'package', progress);
  return import('@tauri-apps/api/core').then(({ invoke }) => invoke<string>('save_session_package', { url }));
}
