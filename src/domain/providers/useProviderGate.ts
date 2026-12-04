import { onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import { getConnectionScope } from '../../core/api/client.ts';
import { bus } from '../../core/bus.ts';
import { hasReadyProvider } from '../../core/providerReadiness.ts';
import { tryPlatform } from '../../platform/index.ts';
import { errorText } from '../../core/errors.ts';
import { configSnapshot } from '../../core/api/endpoints.ts';
import { ApiError } from '../../core/api/client.ts';

// The last answer is remembered per server so the app renders at once on the
// next launch; the check still runs and switches to setup if that changed.
// A server that refuses this browser's token (or the lack of one) is `locked`:
// the app asks for one instead.
const REMEMBER = 'wish.providerGate.ready';
function rememberedReady() {
  try {
    return tryPlatform('storage')?.get(REMEMBER) === getConnectionScope();
  } catch {
    return false;
  }
}
function remember(ready: boolean) {
  try {
    if (ready) tryPlatform('storage')?.set(REMEMBER, getConnectionScope());
    else tryPlatform('storage')?.remove(REMEMBER);
  } catch {
    /* storage unavailable */
  }
}

export function useProviderGate(enabled: Readonly<Ref<boolean>>) {
  const state = shallowRef<'checking' | 'required' | 'ready' | 'error' | 'locked'>('checking');
  const error = shallowRef('');
  let controller: AbortController | undefined;
  let generation = 0;
  async function refresh() {
    if (!enabled.value) return;
    controller?.abort();
    controller = new AbortController();
    const own = ++generation;
    try {
      const result = await configSnapshot({ signal: controller.signal });
      if (own !== generation) return;
      error.value = '';
      state.value = hasReadyProvider(result.config) ? 'ready' : 'required';
      remember(state.value === 'ready');
    } catch (cause) {
      if (own !== generation) return;
      error.value = errorText(cause);
      if (cause instanceof ApiError && cause.status === 401) {
        state.value = 'locked';
        remember(false);
        return;
      }
      // An interrupted control-plane connection must not tear down an open chat.
      if (state.value !== 'ready' && state.value !== 'required') state.value = 'error';
    }
  }
  const offs = [bus.on('configuration.changed', refresh), bus.on('sync.snapshot', refresh)];
  const stop = watch(
    enabled,
    (ready) => {
      if (ready) {
        if (state.value === 'checking' && rememberedReady()) state.value = 'ready';
        void refresh();
      } else {
        generation++;
        controller?.abort();
      }
    },
    { immediate: true },
  );
  onScopeDispose(() => {
    generation++;
    controller?.abort();
    stop();
    offs.forEach((off) => off());
  });
  return { state, error, refresh };
}
