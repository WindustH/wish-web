import { watch, onScopeDispose } from 'vue';
import type { Router } from 'vue-router';
import { chat } from '../../core/state/chatSlice.ts';
import { pairing } from '../../core/api/pairing.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { platform } from '../../platform/index.ts';
import { bus } from '../../core/bus.ts';

// Only a bare launch/login should resume a session. Explicit links and normal Back/home win.
export function useLastConversation(router: Router) {
  const key = () => `sessions.last-open.${getConnectionScope()}`;
  const store = platform('storage');
  let initial = true;
  watch(
    [pairing, router.currentRoute, () => chat.snapshot.value?.id],
    ([grant, route, loaded]) => {
      if (grant.status !== 'ready' || !route.matched.length) return;
      if (initial) {
        initial = false;
        if (route.name === 'sessions' && route.redirectedFrom?.fullPath === '/') {
          const id = store.get(key());
          // Resume is an ordinary visit from Home. Replacing Home makes the restored
          // conversation the first entry and leaves system Back with no in-app destination.
          if (id) void router.push({ name: 'chat', params: { id } });
        }
      }
      const id = route.params.id;
      if (typeof id === 'string' && loaded === id && store.get(key()) !== id) store.set(key(), id);
    },
    { immediate: true, flush: 'sync' },
  );
  function forget(id: string | null) {
    if (id && pairing.value.status === 'ready' && store.get(key()) === id) store.remove(key());
  }
  watch(chat.missingSessionId, forget, { flush: 'sync' });
  onScopeDispose(bus.on('tombstone.session', ({ id }) => forget(id)));
  onScopeDispose(
    bus.on('session.lifecycles', ({ ids, restored }) => {
      if (!restored && ids?.includes(store.get(key()) ?? '')) forget(store.get(key()));
    }),
  );
}
