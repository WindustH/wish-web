// Bootstrap: platform → core (theme/i18n/prefs/sync) → Vue app.
import { cfg } from './core/config.ts';
import { createApp, watch } from 'vue';
import { registerBrowserPlatform } from './platform/browser/index.ts';
import { tryPlatform } from './platform/index.ts';
import { platform } from './platform/index.ts';
import { theme } from './core/theme/index.ts';
import { i18n } from './core/i18n/index.ts';
import { prefs } from './core/state/prefsSlice.ts';
import { sessions } from './core/state/sessionsSlice.ts';
import { bus } from './core/bus.ts';
import { sync } from './core/state/syncSlice.ts';
import { chat } from './core/state/chatSlice.ts';
import { toast } from './ui/toast.ts';
import { applyTokens } from './ui/applyTokens.ts';
import { installViewport } from './ui/viewport.ts';
import { initPWA } from './ui/pwa.ts';
import { sessionSearchCommands } from './features/sessions/searchCommands.ts';
import { sessionSidebarCommands } from './features/sessions/sidebarCommands.ts';
import { quickSwitchOpen } from './features/shell/quickSwitch.ts';
import { interruptReply } from './domain/chat/interruptReply.ts';
import { installProviderUnavailableReports } from './domain/chat/providerUnavailable.ts';
import { navigateWorkspace } from './features/sessions/workspaceKeyboard.ts';
import { helpOpen } from './features/shell/help.ts';
import { installShortcuts } from './features/shell/shortcuts.ts';
import { installTouchGestures } from './features/shell/touchGestures.ts';
import App from './App.vue';
import { createUnhandledRejectionReporter } from './ui/unhandledErrors.ts';
import { showError } from './ui/errorDialog.ts';
import { tr } from './core/i18n/tr.ts';
import { router } from './router.ts';
import { installExternalLinks, isNativeApp } from './platform/native.ts';
import { setAndroidSurfaceColor } from './ui/androidScrim.ts';
import { beginPairing, pairing } from './core/api/pairing.ts';
import { installConnectionLifecycle } from './features/connection/connectionLifecycle.ts';

import './generated/fonts/montserrat.css';
import './generated/fonts/bitter.css';
import './styles/math.css';
import './styles/codeHighlight.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/features.css';
import { installActivityRecorder } from './domain/diagnostics/activityRecorder.ts';
import { installScrollStallLog } from './domain/diagnostics/scrollStalls.ts';

beginPairing();
applyTokens();
const stopViewport = installViewport();
registerBrowserPlatform({ namespace: cfg.meta.storageNamespace, version: cfg.meta.storageVersion });
const stopTextSize = watch(
  prefs.textSize,
  (size) => {
    document.documentElement.style.setProperty('--text-size', String(size));
  },
  { immediate: true, flush: 'sync' },
);

// The app supplies its own message actions; unused browser context menus
// should not appear on right-click or touch hold elsewhere in the UI. Parts
// with a context menu of their own (marked data-context-menu) take the event
// themselves, and suppress the browser's too, even where theirs does not open.
const stopStallLog = installScrollStallLog();
const stopActivityRecorder = installActivityRecorder(router);

function onContextMenu(event: MouseEvent) {
  if (!(
    event.target instanceof Element &&
    event.target.closest(
      '[data-context-menu], input, textarea, select, [contenteditable], pre, .markdown, .error-dialog-message',
    )
  ))
    event.preventDefault();
}
document.addEventListener('contextmenu', onContextMenu, true);
const stopSystemListeners: Array<() => void> = [];
if (isNativeApp()) {
  stopSystemListeners.push(
    installExternalLinks((error) => showError({ title: tr('无法打开浏览器', 'Could not open browser'), error })),
  );
}

// theme: system watch + apply resolved + meta theme-color sync
const mq = matchMedia('(prefers-color-scheme: dark)');
theme.init({
  storageAdapter: tryPlatform('storage'),
  watchSystem: (cb: () => void) => {
    mq.addEventListener('change', cb);
    stopSystemListeners.push(() => mq.removeEventListener('change', cb));
  },
  readSystem: () => (mq.matches ? 'dark' : 'light'),
});
const stopTheme = watch(
  theme.resolved,
  (r) => {
    document.documentElement.dataset.theme = r;
    const meta = document.querySelector('meta[name="theme-color"]');
    const surface = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    if (meta) (meta as HTMLMetaElement).content = surface;
    setAndroidSurfaceColor(surface);
  },
  { immediate: true },
);

// i18n: the chosen language, or the browser's; <html lang> follows the one shown.
i18n.init({
  storageAdapter: tryPlatform('storage'),
  readSystem: () => (navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean)),
  watchSystem: (cb: () => void) => {
    addEventListener('languagechange', cb);
    stopSystemListeners.push(() => removeEventListener('languagechange', cb));
  },
});
const stopLocale = watch(
  i18n.locale,
  (l) => {
    document.documentElement.lang = l;
  },
  { immediate: true },
);

const sshRecovery = isNativeApp() ? await import('./features/connection/nativeSshRecovery.ts') : null;
const restoreSsh = sshRecovery
  ? (signal: AbortSignal, base?: string) => sshRecovery.restoreSsh(base, signal)
  : undefined;
let hydrated = false;
const stopHydration = watch(
  pairing,
  (state) => {
    if (!hydrated && state.status === 'ready') {
      // The verified account scope is now installed. Never hydrate the previous account by default.
      hydrated = true;
      sessions.hydrate();
    }
  },
  { flush: 'sync' },
);
prefs.load();
const stopProviderReports = installProviderUnavailableReports();
// Establish the notifier's snapshot baseline before the first admitted stream.
const { installBackgroundNotify } = await import('./domain/chat/notify.ts');
const stopBackgroundNotify = installBackgroundNotify(
  (id) => router.currentRoute.value.params.id === id,
  (parent) => void router.push({ name: 'chat', params: { id: parent }, query: { panel: 'subagents' } }),
  (id) => chat.sessionId.value === id,
  (id) => router.currentRoute.value.name === 'chat' && router.currentRoute.value.params.id === id,
);
const connectionLifecycle = installConnectionLifecycle(restoreSsh);
const stopProtocolError = watch(sync.protocolError, (err) => {
  if (err) toast(i18n.t('sync.protocolError'), { tone: 'error' });
});

// Keep the screen awake while a run is active, on any supported device.
let stopKeepAwake = () => {};
{
  const app = platform('app');
  const stop = watch([() => chat.stream.value.active, prefs.keepAwake], ([active, enabled]) => {
    void app.keepAwake(active && enabled);
  });
  stopKeepAwake = () => {
    stop();
    void app.keepAwake(false);
  };
}

const app = createApp(App, { retryConnection: connectionLifecycle.retry });
app.config.errorHandler = (error, _instance, info) => {
  console.error('Vue error:', info, error);
  showError({ title: tr('界面发生错误', 'Interface error'), error });
};
const reportRejection = createUnhandledRejectionReporter(() => toast(i18n.t('errors.background'), { tone: 'error' }));
window.addEventListener('unhandledrejection', reportRejection);
let stopShortcuts = () => {};
let stopTouchGestures = () => {};
app.onUnmount(() => {
  connectionLifecycle.dispose();
  stopHydration();
  stopBackgroundNotify();
  stopProviderReports();
  stopTheme();
  stopLocale();
  stopProtocolError();
  stopKeepAwake();
  stopShortcuts();
  stopTouchGestures();
  stopSystemListeners.forEach((stop) => stop());
  document.removeEventListener('contextmenu', onContextMenu, true);
  stopTextSize();
  stopViewport();
  sync.stop();
  stopStallLog();
  stopActivityRecorder();
  window.removeEventListener('unhandledrejection', reportRejection);
});
app.use(router);
app.mount('#app');
// Keep the large Unicode-range tables off the render-blocking stylesheet.
void Promise.all([
  import('./generated/fonts/sarasa.css'),
  import('./generated/fonts/maple.css'),
  import('@fontsource-variable/noto-serif-sc/index.css'),
]).catch((error) => console.warn('Font styles unavailable', error));

function showSessionSwitch(open?: boolean) {
  const route = router.currentRoute.value;
  if (route.meta.section === 'sessions' && route.name !== 'all-sessions') {
    bus.emit('session.command-palette', { scope: 'sessions', open });
  } else quickSwitchOpen.value = open ?? !quickSwitchOpen.value;
}

stopShortcuts = installShortcuts({
  navigateWorkspace,
  get interruptReply() {
    const { meta, params } = router.currentRoute.value;
    const id = params.id;
    return meta.section === 'sessions' && typeof id === 'string' ? () => void interruptReply(id) : undefined;
  },
  quickSwitchSessions: () => {
    showSessionSwitch();
  },
  get quickSwitchFiles() {
    const { meta, params } = router.currentRoute.value;
    const id = params.id;
    return meta.section === 'sessions' && typeof id === 'string'
      ? () => bus.emit('library.quick-switch', { session: id })
      : undefined;
  },
  ...sessionSearchCommands(router),
  ...sessionSidebarCommands(router),
  openHelp: () => {
    helpOpen.value = true;
  },
  openSettings: () => {
    void router.push('/settings');
  },
  openNewSession: () => {
    void router.push('/new');
  },
});

stopTouchGestures = installTouchGestures({
  canTrigger: () => pairing.value.status === 'ready',
  canRun: (action) => {
    const { meta, params } = router.currentRoute.value;
    if (action === 'commandPalette') return meta.section === 'sessions';
    if (action === 'quickSwitchFiles') return meta.section === 'sessions' && typeof params.id === 'string';
    return true;
  },
  preview: (target) => {
    if (target === 'commandPalette') bus.emit('session.command-palette', { open: true });
    else if (target === 'quickSwitchSessions') showSessionSwitch(true);
    else if (target === 'quickSwitchFiles') {
      const id = router.currentRoute.value.params.id;
      if (typeof id === 'string') bus.emit('library.quick-switch', { session: id, open: true });
    }
  },
  cancel: (target) => {
    if (target === 'commandPalette') bus.emit('session.command-palette', { open: false });
    else if (target === 'quickSwitchSessions') showSessionSwitch(false);
    else if (target === 'quickSwitchFiles') {
      const id = router.currentRoute.value.params.id;
      if (typeof id === 'string') bus.emit('library.quick-switch', { session: id, open: false });
    }
  },
  trigger: (action) => {
    if (action === 'newSession') void router.push('/new');
  },
});

app.onUnmount(initPWA());

if (import.meta.hot) import.meta.hot.dispose(() => app.unmount());
