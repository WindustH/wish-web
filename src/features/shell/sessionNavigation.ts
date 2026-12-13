import { shallowRef } from 'vue';
import { backLayers } from '../../ui/backLayers.ts';
import type { Router } from 'vue-router';

// Navigation remembers where a conversation was opened from, including an explicit return to the
// mobile list. The URL remains the current view's authority.
const lastSessionParent = shallowRef('/sessions');
let parentSessionId: string | undefined;

export function installSessionNavigation(router: Router) {
  router.afterEach((to, from, failure) => {
    if (failure) return;
    if (!to.params.id) return;
    const saved = router.options.history.state.sessionParent;
    const id = String(to.params.id);
    const parent =
      saved === '/sessions' || saved === '/sessions/all'
        ? saved
        : from.name === 'all-sessions'
          ? '/sessions/all'
          : from.name === 'sessions' || from.name === 'new-chat'
            ? '/sessions'
            : from.params.id || id === parentSessionId
              ? lastSessionParent.value
              : '/sessions';
    lastSessionParent.value = parent;
    parentSessionId = id;
    // Keep the source with this history entry, including reload and browser Back.
    router.options.history.replace(to.fullPath, { sessionParent: parent });
  });
}

// A closed settings tree can leave multiple routes behind a conversation. Only a
// list or a different conversation is a return visit, never a panel or query change.
export function previousChatVisit(router: Router) {
  const previous = router.options.history.state.back;
  if (typeof previous !== 'string' || !previous.startsWith('/') || previous.startsWith('//')) return null;
  const route = router.resolve(previous);
  if (route.name === 'sessions' || route.name === 'all-sessions') return route;
  return route.name === 'chat' && route.params.id !== router.currentRoute.value.params.id ? route : null;
}

/** Android Back, browser Back, keyboard and the conversation header share one policy. */
export function backFromChat(router: Router, parentId: string | null) {
  if (!previousChatVisit(router)) {
    void router.replace(parentId ? { name: 'chat', params: { id: parentId } } : lastSessionParent.value);
    return;
  }
  const layers = backLayers();
  if (layers)
    layers.backToVisit(
      () => router.back(),
      () => router.go(-2),
    );
  else router.back();
}
