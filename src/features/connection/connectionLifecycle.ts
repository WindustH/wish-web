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
import { dismissToast, toast } from '../../ui/toast.ts';

type RestoreSsh = Parameters<typeof applyConnection>[0];
export function installConnectionLifecycle(restoreSsh?: RestoreSsh) {
  let connectionNotice: number | undefined;
  let authNotice: number | undefined;
  function clearConnectionNotice() {
    if (connectionNotice !== undefined) dismissToast(connectionNotice);
    connectionNotice = undefined;
  }
  let lastOperation: Promise<void> | undefined;
  let started = false;
  let awake = false;
  let repairing = false;
  let repairTimer: ReturnType<typeof setTimeout> | undefined;
  function freezeStreams() {
    clearTimeout(repairTimer);
    awake = false;
    sync.setVisible(false);
    chat.setVisible(false);
  }
  function resumeStreams(force = false) {
    if (document.hidden || pairing.value.status !== 'ready' || (awake && !force)) return;
    awake = true;
    sync.setVisible(true);
    chat.setVisible(true);
    if (!started) {
      started = true;
      sync.start();
    } else sync.reconnectNow();
    chat.reconnectNow();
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
      if (manual) void repairTunnel();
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
  async function repairTunnel() {
    if (
      !restoreSsh ||
      repairing ||
      !awake ||
      sync.state.value !== 'disconnected' ||
      platform('storage').get('ssh.connected') !== '1'
    )
      return;
    clearTimeout(repairTimer);
    repairing = true;
    try {
      await repairSshTransport(restoreSsh);
      if (awake) resumeStreams(true);
    } catch {
      // SSE keeps retrying independently; a dead tunnel needs another transport attempt as well.
      if (awake) repairTimer = setTimeout(() => void repairTunnel(), 15_000);
    } finally {
      repairing = false;
    }
  }
  const stopPairing = watch(
    pairing,
    (state) => {
      if (state.status !== 'ready') freezeStreams();
      if (state.status === 'blocked' || state.status === 'locked' || state.status === 'signed-out') {
        clearConnectionNotice();
        if (started) sync.stop();
        started = false;
      }
    },
    { flush: 'sync' },
  );
  const stopState = watch(sync.state, (state) => {
    if (state !== 'disconnected') clearConnectionNotice();
    else if (pairing.value.status === 'ready' && connectionNotice === undefined && authNotice === undefined) {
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
    clearConnectionNotice();
    if (authNotice !== undefined) return;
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
      stopPairing();
      stopState();
      stopDenied();
      clearConnectionNotice();
      if (authNotice !== undefined) dismissToast(authNotice);
    },
  };
}
