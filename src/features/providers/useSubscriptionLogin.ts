import { onMounted, onScopeDispose, ref, watch } from 'vue';
import { API_CONTRACT, pairedSignal } from '../../core/api/pairing.ts';
import { ApiError, authHeaders } from '../../core/api/client.ts';
import {
  browserLoginComplete,
  browserLoginStart,
  browserLoginStatus,
  copilotLoginStart,
  copilotLoginStatus,
  type BrowserLoginKind,
} from '../../core/api/providers.ts';
import { describeEmbeddedError, describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import {
  isNativeApp,
  openAuthUrl,
  returnToNativeApp,
  startOAuthCallbackRelay,
  stopOAuthCallbackRelay,
} from '../../platform/native.ts';

export type SubscriptionKind = BrowserLoginKind | 'copilot';

type StatusCheck = 'pending' | 'processing' | 'ended' | 'unavailable' | 'paused';

export function useSubscriptionLogin(
  props: { provider: string; kind: SubscriptionKind; save: () => Promise<boolean> },
  onComplete: () => void,
) {
  const starting = ref(false),
    submitting = ref(false),
    recovering = ref(false),
    completed = ref(false),
    closeUnconfirmed = ref(false);
  const url = ref(''),
    code = ref(''),
    callbackUrl = ref(''),
    message = ref('');
  let attempt: AbortController | undefined;
  let poll: { controller: AbortController; result: Promise<StatusCheck> } | undefined;
  let relayConfirmed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let tab: Window | null = null;
  let delay = 1500;

  function pausePolling() {
    clearTimeout(timer);
    poll?.controller.abort();
    poll = undefined;
  }
  function reset() {
    pausePolling();
    attempt?.abort();
    attempt = undefined;
    tab?.close();
    tab = null;
    starting.value = submitting.value = recovering.value = false;
    url.value = code.value = callbackUrl.value = message.value = '';
    delay = 1500;
    relayConfirmed = completed.value = closeUnconfirmed.value = false;
  }
  function succeed() {
    reset();
    completed.value = true;
    onComplete();
  }
  function schedulePoll() {
    clearTimeout(timer);
    if (url.value && !document.hidden) timer = setTimeout(checkStatus, delay);
  }
  function checkStatus(): Promise<StatusCheck> {
    if (document.hidden || !url.value) return Promise.resolve('paused');
    if (relayConfirmed) {
      succeed();
      return Promise.resolve('ended');
    }
    if (poll) return poll.result;
    clearTimeout(timer);
    const controller = new AbortController();
    const result = readStatus(controller.signal).finally(() => {
      if (poll?.controller === controller) {
        poll = undefined;
        schedulePoll();
      }
    });
    poll = { controller, result };
    return result;
  }
  async function readStatus(signal: AbortSignal): Promise<StatusCheck> {
    const opts = { signal, timeoutMs: 3500 };
    try {
      const result =
        props.kind === 'copilot'
          ? await copilotLoginStatus(props.provider, opts)
          : await browserLoginStatus(props.provider, props.kind, opts);
      if (signal.aborted) return 'paused';
      closeUnconfirmed.value = false;
      if (result.status === 'complete') {
        succeed();
        return 'ended';
      }
      if (['failed', 'expired', 'idle'].includes(result.status)) {
        reset();
        message.value = describeEmbeddedError(
          result.error_code,
          result.error,
          result.error_details,
          tr('本次登录已结束，请重新登录。', 'This sign-in has ended. Start again.'),
        );
        return 'ended';
      }
      delay = 1500;
      return result.status === 'processing' ? 'processing' : 'pending';
    } catch (error) {
      if (signal.aborted) return 'paused';
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        ![408, 429].includes(error.status)
      ) {
        reset();
        message.value = describeError(error).message;
        return 'ended';
      }
      delay = Math.min(delay * 2, 15000);
      return 'unavailable';
    }
  }
  async function checkBeforeClose() {
    if (submitting.value || (starting.value && !url.value)) return false;
    if (!url.value) return true;
    const current = attempt;
    let status = await checkStatus();
    // A foreground request may already be in flight with a pre-callback status.
    // Give that request and a reconnecting transport one fresh read before leaving.
    if (current === attempt && status !== 'ended' && status !== 'paused') {
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (current === attempt) status = await checkStatus();
    }
    if (current !== attempt) return !attempt;
    closeUnconfirmed.value = status === 'unavailable';
    return status === 'pending' || status === 'ended';
  }
  function visibilityChanged() {
    if (document.hidden) pausePolling();
    else void checkStatus();
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('focus', checkStatus);
    window.addEventListener('pageshow', checkStatus);
  });
  watch([() => props.provider, () => props.kind], reset, { flush: 'sync' });
  onScopeDispose(() => {
    reset();
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener('focus', checkStatus);
    window.removeEventListener('pageshow', checkStatus);
  });

  async function reopen(reservedTab?: Window | null) {
    const current = attempt;
    try {
      await openAuthUrl(url.value, reservedTab);
    } catch {
      if (current === attempt)
        message.value = tr(
          '浏览器未能打开。请复制授权链接，在系统浏览器中打开。',
          'Copy the authorization link and open it in your browser.',
        );
    }
  }
  async function start() {
    if (starting.value || submitting.value) return;
    reset();
    const current = new AbortController();
    attempt = current;
    starting.value = true;
    try {
      if (!isNativeApp()) {
        tab = window.open('', '_blank');
        if (tab) tab.opener = null;
      }
      const saved = await props.save();
      if (current.signal.aborted) return;
      if (!saved) return reset();
      // A reloaded WebView can start another sign-in while its previous native listener still exists.
      if (isNativeApp()) {
        await stopOAuthCallbackRelay().catch(() => {});
        if (current.signal.aborted) return;
      }
      const opts = { signal: current.signal };
      if (props.kind === 'copilot') {
        const result = await copilotLoginStart(props.provider, opts);
        if (current.signal.aborted) return;
        url.value = result.verification_uri;
        code.value = result.user_code;
      } else {
        const result = await browserLoginStart(props.provider, props.kind, opts);
        if (current.signal.aborted) return;
        url.value = result.authorization_url;
        if (isNativeApp()) {
          // A busy or unavailable loopback port leaves the manual callback flow usable.
          const epoch = pairedSignal();
          if (epoch) {
            const stop = () => current.abort();
            epoch.addEventListener('abort', stop, { once: true, signal: current.signal });
          }
          await startOAuthCallbackRelay(
            props.provider,
            props.kind,
            url.value,
            authHeaders().authorization,
            API_CONTRACT,
            current.signal,
            () => {
              relayConfirmed = true;
              returnToNativeApp();
              if (!document.hidden) void checkStatus();
            },
          ).catch(() => {});
          if (current.signal.aborted) return;
        }
      }
      schedulePoll();
      if (isNativeApp() || tab) await reopen(tab);
    } catch (error) {
      if (current.signal.aborted) return;
      reset();
      message.value = describeError(error).message;
    } finally {
      if (current === attempt) starting.value = false;
    }
  }
  async function complete() {
    if (
      props.kind === 'copilot' ||
      (!url.value && !recovering.value) ||
      !callbackUrl.value.trim() ||
      submitting.value ||
      starting.value
    )
      return;
    // After Android restarts Wish, Core can still validate a callback from the earlier browser session.
    const current = (attempt ??= new AbortController());
    submitting.value = true;
    try {
      await browserLoginComplete(props.provider, props.kind, callbackUrl.value.trim(), { signal: current.signal });
      if (!current.signal.aborted) succeed();
    } catch (error) {
      if (!current.signal.aborted) message.value = describeError(error).message;
    } finally {
      if (attempt === current) submitting.value = false;
    }
  }
  return {
    checkBeforeClose,
    completed,
    closeUnconfirmed,
    stopWaiting: reset,
    starting,
    submitting,
    recovering,
    url,
    code,
    callbackUrl,
    message,
    start,
    reopen,
    complete,
  };
}
