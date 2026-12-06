import { nextTick, onScopeDispose, ref, watch, type Ref } from 'vue';
import type { Router } from 'vue-router';
import { backToVisit, previousVisit } from './sessionNavigation.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { backLayers } from '../../ui/backLayers.ts';
import { pageBackTarget } from './pageBackTarget.ts';
import { isAndroidApp, isNativeApp, exitNativeApp, listenAndroidBack } from '../../platform/native.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { toast } from '../../ui/toast.ts';
import { tr } from '../../core/i18n/tr.ts';

// Taken before the application starts adding dialog and route entries.
const entryHistoryLength = window.history.length;

export function useMobileBackNavigation(router: Router, mobile: Ref<boolean>, backgroundPath: () => string) {
  const exitRequested = ref(false);
  let leaving = false;
  const lifetime = new AbortController();
  const navigation = backLayers();

  function returnFromChat() {
    const route = router.currentRoute.value;
    if (route.name !== 'chat') return false;
    if (previousVisit(router)) {
      backToVisit(router);
      return true;
    }
    const snapshot = chat.snapshot.value;
    if (snapshot?.id === route.params.id && snapshot?.parent_id) {
      void router.replace({ name: 'chat', params: { id: snapshot.parent_id } });
      return true;
    }
    return false;
  }
  navigation?.setKeyboardPageBack(() => {
    const route = router.currentRoute.value;
    if (returnFromChat()) return;
    const parent = pageBackTarget(route.path, route.query, backgroundPath());
    // q returns within Wish; only the system Back flow offers to exit the frontend.
    if (parent && parent !== route.fullPath) void router.replace(parent);
  });

  function back() {
    if (exitRequested.value) {
      exitRequested.value = false;
      return;
    }
    const route = router.currentRoute.value;
    if (returnFromChat()) return;
    const parent = pageBackTarget(route.path, route.query, backgroundPath());
    if (parent) void router.replace(parent);
    else exitRequested.value = true;
  }
  if (isAndroidApp()) {
    // Without a listener Tauri may finish the Activity instead of sending a popstate.
    const listener = listenAndroidBack(() => {
      if (leaving || lifetime.signal.aborted) return;
      if (navigation) navigation.systemBack(back);
      else back();
    });
    void listener.catch((cause) => console.warn('Android Back registration failed', cause));
    onScopeDispose(() => {
      void listener.then((value) => value.unregister()).catch(() => {});
    });
  }
  watch(mobile, (enabled) => navigation?.setPageBack(enabled && !leaving ? back : undefined), { immediate: true });
  const removeRouteListener = router.afterEach(() => {
    exitRequested.value = false;
    restoreBoundary();
  });
  onScopeDispose(() => {
    lifetime.abort();
    removeRouteListener();
    navigation?.setPageBack(undefined);
    navigation?.setKeyboardPageBack(undefined);
  });

  async function confirmExit() {
    if (leaving) return;
    leaving = true;
    if (isNativeApp()) {
      try {
        await exitNativeApp();
      } catch (error) {
        leaving = false;
        toast(describeError(error).message, { tone: 'error' });
      }
      return;
    }
    exitRequested.value = false;
    // The confirmation host unmounts before removing the history boundary, releasing its
    // focus and pointer locks even when the browser cannot close an installed web app.
    await nextTick();
    const removedBoundary = await navigation?.releasePageBoundary();
    if (lifetime.signal.aborted) return;
    // Popping the sentinel leaves it in forward history; history.length still includes it.
    const internalEntries = Math.max(0, window.history.length - entryHistoryLength - Number(!!removedBoundary));
    if (entryHistoryLength > 1) {
      window.history.go(-(internalEntries + 1));
    } else {
      // Browsers do not expose a portable "close PWA" API. Hand the next system Back to
      // the browser only after explicit consent; returning to the app restores protection.
      if (internalEntries > 0) {
        const homeUrl = window.location.href;
        const homeState = window.history.state;
        const finish = (event: PopStateEvent) => {
          event.stopImmediatePropagation();
          window.removeEventListener('popstate', finish, true);
          window.history.replaceState({ ...homeState, position: 0, back: null }, '', homeUrl);
          toast(tr('再按一次系统返回键退出', 'Press the system Back button again to exit'));
        };
        window.addEventListener('popstate', finish, { capture: true, once: true, signal: lifetime.signal });
        window.history.go(-internalEntries);
      } else toast(tr('再按一次系统返回键退出', 'Press the system Back button again to exit'));
    }
  }
  function restoreBoundary() {
    if (!leaving) return;
    leaving = false;
    if (mobile.value) navigation?.setPageBack(back);
  }
  window.addEventListener('pageshow', restoreBoundary);
  onScopeDispose(() => window.removeEventListener('pageshow', restoreBoundary));
  return { exitRequested, confirmExit };
}
