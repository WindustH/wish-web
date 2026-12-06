import { holdForegroundReads } from '../../core/api/foregroundReads.ts';
import { watch } from 'vue';
import { bus } from '../../core/bus.ts';
import {
  accountSelectionChanged,
  applyConnection,
  isSignedOut,
  signOut,
  repairSshTransport,
} from '../../core/connection.ts';
import { pairing, signOutPairing } from '../../core/api/pairing.ts';
import { errorDetail } from '../../core/errors.ts';
import { tr } from '../../core/i18n/tr.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { sync } from '../../core/state/syncSlice.ts';
import { platform } from '../../platform/index.ts';
import { dismissToast, toast, useToasts } from '../../ui/toast.ts';

type RestoreSsh = Parameters<typeof applyConnection>[0];
export function installConnectionLifecycle(restoreSsh?: RestoreSsh) {
  let connectionNotice: number | undefined;
  let authNotice: number | undefined;
  const notices = useToasts();
  const isShowing = (id: number | undefined) => id !== undefined && notices.value.some((item) => item.id === id);
  function clearAuthNotice() {
    if (authNotice !== undefined) dismissToast(authNotice);
    authNotice = undefined;
  }
  function clearConnectionNotice() {
    if (connectionNotice !== undefined) dismissToast(connectionNotice);
    connectionNotice = undefined;
  }
  let lastOperation: Promise<void> | undefined;
  let started = false;
  let awake = false;
  let repairing = false;
  let repairTimer: ReturnType<typeof setTimeout> | undefined;
  let waking = false;
  let releaseReads: (() => void) | undefined;
  let chatFallback: ReturnType<typeof setTimeout> | undefined;
  let wakeTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 1000;
  const offlineStream = () => sync.state.value !== 'online';
  function clearWake() {
    clearTimeout(wakeTimer);
    clearTimeout(chatFallback);
    releaseReads?.();
    releaseReads = undefined;
    waking = false;
  }
  function freezeStreams() {
    clearWake();
    retryMs = 1000;
    clearTimeout(repairTimer);
    repairTimer = undefined;
    awake = false;
    sync.setVisible(false);
    chat.setVisible(false);
  }
  function resumeStreams(force = false) {
    if (document.hidden || pairing.value.status !== 'ready' || (awake && !force)) return;
    const nativeWake = started && !awake && !!restoreSsh;
    awake = true;
    if (nativeWake) {
      waking = true;
      releaseReads = holdForegroundReads(6500);
      chatFallback = setTimeout(() => {
        if (waking && awake) {
          clearWake();
          chat.setVisible(true);
          chat.reconnectNow();
        }
      }, 6500);
      // A suspended TCP socket may not fail until the 10s SSE header timeout.
      wakeTimer = setTimeout(() => void repairTunnel(true), 2500);
    }
    sync.setVisible(true);
    chat.setVisible(!waking);
    if (!started) {
      started = true;
      sync.start();
    } else sync.reconnectNow();
    if (!waking) chat.reconnectNow();
  }
  function reconnect(manual = false) {
    const status = pairing.value.status;
    if (isSignedOut()) {
      if (status !== 'signed-out') signOutPairing();
      return;
    }
    if (document.hidden || (!manual && (status === 'blocked' || status === 'locked'))) return;
    if (status === 'ready') {
      if (accountSelectionChanged()) {
        signOutPairing();
        location.reload();
        return;
      }
      resumeStreams(manual);
      if (manual) void repairTunnel(true);
      return;
    }
    if (status === 'signed-out') return;
    const operation = applyConnection(restoreSsh);
    if (operation === lastOperation) return;
    lastOperation = operation;
    void operation.then(() => {
      if (lastOperation !== operation) return;
      lastOperation = undefined;
      resumeStreams();
    });
  }
  async function repairTunnel(early = false) {
    if (
      !restoreSsh ||
      repairing ||
      !awake ||
      pairing.value.status !== 'ready' ||
      sync.authorizationDenied.value ||
      (sync.state.value !== 'disconnected' && !(early && sync.state.value !== 'online')) ||
      platform('storage').get('ssh.connected') !== '1'
    )
      return;
    clearTimeout(repairTimer);
    repairTimer = undefined;
    clearTimeout(wakeTimer);
    repairing = true;
    try {
      await repairSshTransport(restoreSsh);
      if (awake) resumeStreams(true);
    } catch {
      // SSE keeps retrying independently; a dead tunnel needs another transport attempt as well.
    } finally {
      repairing = false;
      if (awake && offlineStream() && pairing.value.status === 'ready' && !sync.authorizationDenied.value) {
        repairTimer = setTimeout(() => void repairTunnel(true), retryMs);
        retryMs = Math.min(15_000, retryMs * 2);
      }
    }
  }
  const stopPairing = watch(
    pairing,
    (state) => {
      if (state.status !== 'ready') freezeStreams();
      if (state.status === 'blocked' || state.status === 'locked' || state.status === 'signed-out') {
        clearConnectionNotice();
        clearAuthNotice();
        if (started) sync.stop();
        started = false;
      }
    },
    { flush: 'sync' },
  );
  const stopTransport = bus.on('sync.transport-failure', ({ status }) => {
    if (waking && repairTimer === undefined && (status == null || [502, 503, 504].includes(status)))
      void repairTunnel(true);
  });
  const stopState = watch(sync.state, (state) => {
    if (state === 'online') {
      clearAuthNotice();
      clearTimeout(repairTimer);
      repairTimer = undefined;
      retryMs = 1000;
      if (waking) {
        clearWake();
        chat.setVisible(true);
        chat.reconnectNow();
      }
    }
    if (state !== 'disconnected') clearConnectionNotice();
    else if (pairing.value.status === 'ready' && !isShowing(connectionNotice) && !isShowing(authNotice)) {
      void repairTunnel();
      connectionNotice = toast(
        tr('暂时无法连接到服务器，仍在尝试重连', 'Unable to reach the server. Still trying to reconnect.'),
        {
          tone: 'warning',
          persistent: true,
          action: { label: tr('立即重试', 'Retry now'), run: () => reconnect(true), keepOpen: true },
        },
      );
    }
  });
  const stopDenied = bus.on('connection.denied', () => {
    clearWake();
    clearTimeout(repairTimer);
    clearConnectionNotice();
    if (isShowing(authNotice)) return;
    authNotice = toast(
      tr('服务器拒绝了当前凭据，请重新登录。', 'The server refused these credentials. Sign in again.'),
      {
        tone: 'error',
        persistent: true,
        action: {
          label: tr('重新登录', 'Sign in again'),
          run: () => void signOut().catch((cause) => toast(errorDetail(cause), { tone: 'error' })),
        },
      },
    );
  });

  // Visibility/online changes resume data streams, not the version handshake. Both the
  // WebView and Activity may report the same transition; a missed Activity event must not
  // leave a visible page permanently paused.
  function visibilityChanged() {
    if (document.hidden) freezeStreams();
    else reconnect();
  }
  const wake = () => reconnect();
  const pageShown = (event: PageTransitionEvent) => {
    if (event.persisted) visibilityChanged();
  };
  window.addEventListener('pagehide', freezeStreams, true);
  window.addEventListener('pageshow', pageShown, true);
  document.addEventListener('visibilitychange', visibilityChanged, true);
  window.addEventListener('online', wake, true);
  window.addEventListener('offline', freezeStreams, true);
  window.addEventListener('wish:android-pause', freezeStreams);
  window.addEventListener('wish:android-resume', wake);
  if (isSignedOut()) signOutPairing();
  else visibilityChanged();
  return {
    retry: () => reconnect(true),
    dispose() {
      window.removeEventListener('pagehide', freezeStreams, true);
      window.removeEventListener('pageshow', pageShown, true);
      document.removeEventListener('visibilitychange', visibilityChanged, true);
      window.removeEventListener('online', wake, true);
      window.removeEventListener('offline', freezeStreams, true);
      window.removeEventListener('wish:android-pause', freezeStreams);
      window.removeEventListener('wish:android-resume', wake);
      awake = false;
      clearTimeout(repairTimer);
      clearWake();
      stopTransport();
      stopPairing();
      stopState();
      stopDenied();
      clearConnectionNotice();
      clearAuthNotice();
    },
  };
}
