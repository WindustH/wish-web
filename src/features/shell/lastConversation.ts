import { ref, watch, onScopeDispose } from 'vue';
import type { Router } from 'vue-router';
import { chat } from '../../core/state/chatSlice.ts';
import { pairing } from '../../core/api/pairing.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { platform } from '../../platform/index.ts';
import { bus } from '../../core/bus.ts';

let silentRestoreTarget: string | null = null;
export function isSilentRestoreNavigation(to: { name?: unknown; params?: Record<string, unknown> }) {
  return silentRestoreTarget != null && to.name === 'chat' && to.params?.id === silentRestoreTarget;
}

// Only a bare launch/login should resume a session, and only if the last active page was a session.
// Explicit links and leaving to any non-session page (Home, New chat, Settings, etc.) clear it.
export function useLastConversation(router: Router) {
  const key = () => `sessions.last-open.${getConnectionScope()}`;
  const store = platform('storage');
  const resuming = ref(false);
  let initial = true;
  let resumingId: string | null = null;
  watch(
    [pairing, router.currentRoute, () => chat.snapshot.value?.id],
    ([grant, route, loaded]) => {
      if (grant.status !== 'ready' || !route.matched.length) return;
      if (initial) {
        initial = false;
        if (route.name === 'sessions' && route.redirectedFrom?.fullPath === '/') {
          const id = store.get(key());
          // Resume keeps Home underneath so system Back still has an in-app destination,
          // while `resuming` holds the shell until the target chat route is active (no flash/motion).
          if (id) {
            resumingId = id;
            resuming.value = true;
            silentRestoreTarget = id;
            void router
              .push({ name: 'chat', params: { id } })
              .catch(() => {})
              .finally(() => {
                if (resumingId === id) resumingId = null;
                if (silentRestoreTarget === id) silentRestoreTarget = null;
                resuming.value = false;
              });
            return;
          }
        }
      }
      const id = route.params.id;
      if (typeof id === 'string') {
        if (resumingId === id) resumingId = null;
        if (loaded === id && store.get(key()) !== id) store.set(key(), id);
      } else if (resumingId === null) {
        store.remove(key());
      }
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
      if (!restored && ids.includes(store.get(key()) ?? '')) forget(store.get(key()));
    }),
  );
  onScopeDispose(() => {
    if (resumingId != null && silentRestoreTarget === resumingId) silentRestoreTarget = null;
  });
  return { resuming };
}
