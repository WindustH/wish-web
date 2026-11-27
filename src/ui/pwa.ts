// A web release belongs to the origin serving the page, independently of the connected backend.
import { watch, shallowRef } from 'vue';
import { sync } from '../core/state/syncSlice.ts';
import { i18n } from '../core/i18n/index.ts';
import { isNativeApp } from '../platform/native.ts';
import { getWebBuildId } from './buildUpdate.ts';
import { toast } from './toast.ts';

export const needRefresh = shallowRef(false);
const CHECK_INTERVAL = 60_000;
const EVENT_COOLDOWN = 10_000;
let offeredBuild: string | undefined;
let offeredWorker: ServiceWorker | undefined;

function offer(worker?: ServiceWorker | null, build?: string, manual = false) {
  if (manual || (worker ? worker !== offeredWorker : build !== offeredBuild)) needRefresh.value = true;
  if (build) offeredBuild = build;
  if (worker) offeredWorker = worker;
}

async function registerWorker() {
  try {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({
      immediate: true,
      onNeedRefresh: async () => {
        const worker = (await navigator.serviceWorker.getRegistration())?.waiting;
        if (worker) offer(worker);
      },
      // Each tab reloads only when its own user accepts the prompt.
      onNeedReload: () => {},
      onRegisterError(error) {
        console.error('[pwa] registration failed:', error);
        toast(i18n.t('pwa.registerFailed'), { tone: 'error' });
      },
    });
  } catch (error) {
    console.error('[pwa] registration module failed:', error);
    toast(i18n.t('pwa.registerFailed'), { tone: 'error' });
  }
}

export async function checkWebUpdate(manual = true): Promise<'current' | 'ready' | 'waiting'> {
  const build = await getWebBuildId();
  if (build === __WEB_BUILD_ID__) return 'current';
  if (!manual && build === offeredBuild) return 'ready';
  const registration = navigator.serviceWorker?.controller && (await navigator.serviceWorker.getRegistration());
  if (registration) {
    try {
      await registration.update();
    } catch (error) {
      console.warn('[pwa] service worker update failed:', error);
    }
    if (registration.installing && !registration.waiting) return 'waiting';
  }
  offer(registration?.waiting, build, manual);
  return 'ready';
}

export function initPWA() {
  if (isNativeApp() || !/^https?:$/.test(location.protocol)) return () => {};
  if ('serviceWorker' in navigator) void registerWorker();

  let lastCheck = -Infinity;
  let checking = false;
  const check = async () => {
    if (document.hidden || !navigator.onLine || checking || performance.now() - lastCheck < EVENT_COOLDOWN) return;
    checking = true;
    lastCheck = performance.now();
    try {
      await checkWebUpdate(false);
    } catch (error) {
      console.warn('[pwa] update check failed:', error);
    } finally {
      checking = false;
    }
  };
  const timer = window.setInterval(check, CHECK_INTERVAL);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  const stop = watch(sync.snapshotRevision, (rev) => {
    if (rev > 1) void check();
  });
  void check();
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    window.removeEventListener('online', check);
    stop();
  };
}

async function clearStaleCaches() {
  if (!('caches' in window)) return;
  const names = await caches.keys();
  await Promise.all(
    names
      .filter((name) => name.startsWith('workbox-precache') || name === 'wish-pages')
      .map((name) => caches.delete(name)),
  );
}

export async function refreshApp() {
  try {
    const container = navigator.serviceWorker;
    const registration = await container?.getRegistration();
    const waiting = registration?.waiting;
    if (waiting) {
      let reloaded = false;
      const reload = () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      };
      container.addEventListener('controllerchange', reload, { once: true });
      window.setTimeout(reload, 3000);
      waiting.postMessage({ type: 'SKIP_WAITING' });
      return;
    }
    // If an old controller is still active without a waiting replacement (install failed,
    // stalled, or was blocked by an untrusted cert), unregister it and drop cached shells
    // so reload cannot bounce back into a stale precached index.html.
    if (registration && container?.controller) {
      await registration.unregister().catch(() => {});
      await clearStaleCaches().catch(() => {});
    }
    location.reload();
  } catch (error) {
    console.error('[pwa] update failed:', error);
    toast(i18n.t('pwa.updateFailed'), { tone: 'error' });
  }
}
