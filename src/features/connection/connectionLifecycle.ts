import { watch } from 'vue';
import { bus } from '../../core/bus.ts';
import { applyConnection, isSignedOut, signOut, suspendConnection } from '../../core/connection.ts';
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
  let androidPaused = false;
  function freezeStreams() {
    sync.setVisible(false);
    chat.setVisible(false);
  }
  function suspend() {
    freezeStreams();
    suspendConnection();
  }
  function resumeStreams() {
    if (document.hidden || androidPaused || pairing.value.status !== 'ready') return;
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
    if (document.hidden || androidPaused || isSignedOut() || (!manual && (status === 'blocked' || status === 'locked')))
      return;
    freezeStreams();
    const operation = applyConnection(restoreSsh);
    if (operation === lastOperation) return;
    lastOperation = operation;
    void operation.then(() => {
      if (lastOperation !== operation) return;
      lastOperation = undefined;
      resumeStreams();
    });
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
    else if (restoreSsh && platform('storage').get('ssh.connected') === '1') reconnect();
    else if (pairing.value.status === 'ready' && connectionNotice === undefined && authNotice === undefined) {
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

  function visibilityChanged() {
    if (document.hidden) suspend();
    else reconnect();
  }
  function pageShown(event: PageTransitionEvent) {
    if (event.persisted) visibilityChanged();
  }
  const online = () => reconnect();
  const androidPause = () => {
    androidPaused = true;
    suspend();
  };
  const androidResume = () => {
    androidPaused = false;
    reconnect();
  };
  // Capture pagehide so app-owned listeners cannot send a stale-generation keepalive.
  window.addEventListener('pagehide', suspend, true);
  window.addEventListener('pageshow', pageShown, true);
  document.addEventListener('visibilitychange', visibilityChanged, true);
  window.addEventListener('online', online, true);
  window.addEventListener('offline', suspend, true);
  window.addEventListener('wish:android-pause', androidPause);
  window.addEventListener('wish:android-resume', androidResume);
  if (isSignedOut()) signOutPairing();
  else if (document.hidden) suspend();
  else if (pairing.value.status === 'ready') resumeStreams();
  else reconnect();
  return {
    retry: () => reconnect(true),
    dispose() {
      window.removeEventListener('pagehide', suspend, true);
      window.removeEventListener('pageshow', pageShown, true);
      document.removeEventListener('visibilitychange', visibilityChanged, true);
      window.removeEventListener('online', online, true);
      window.removeEventListener('offline', suspend, true);
      window.removeEventListener('wish:android-pause', androidPause);
      window.removeEventListener('wish:android-resume', androidResume);
      stopPairing();
      stopState();
      stopDenied();
      clearConnectionNotice();
      if (authNotice !== undefined) dismissToast(authNotice);
    },
  };
}
