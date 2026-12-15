// Local windows and mobile pages share a reusable history boundary. A Back traversal
// restores that boundary before dismissing its top layer, without pushing another entry.
export interface BackLayerBrowser {
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'back' | 'forward'> &
    Partial<Pick<History, 'scrollRestoration'>>;
  location: { href: string };
  addEventListener(type: 'popstate', listener: (event: PopStateEvent) => void, capture: boolean): void;
}
const MARK = '__wishBackLayer';
type Layer = { close: () => unknown; priority: () => number };

export function createBackLayers(browser: BackLayerBrowser, canArm = () => true, nativeSwipe = false) {
  // A local Back/Forward pair dismisses a sheet; it is not a visit to the old
  // reading position saved with either entry. Set this before the first pushState
  // so both entries inherit manual restoration. Cached routes own their own scroll.
  if ('scrollRestoration' in browser.history) browser.history.scrollRestoration = 'manual';
  const layers: Layer[] = [];
  let visitTimer: ReturnType<typeof setTimeout> | undefined;
  let pageBack: (() => unknown) | undefined;
  let keyboardPageBack: (() => unknown) | undefined;
  // A reload may still be sitting on a dialog or a pre-upgrade page boundary.
  const initialToken = browser.history.state?.[MARK];
  let sentinel: { token: string; url: string } | undefined =
    nativeSwipe && typeof initialToken === 'string' ? { token: initialToken, url: browser.location.href } : undefined;
  let cleanup: { promise: Promise<void>; resolve: () => void; url: string; state: Record<string, unknown> } | undefined;
  let queuedPop: ReturnType<typeof setTimeout> | undefined;
  let navigating: Layer[] | undefined;
  let handling = false;
  let restoring: (() => void) | undefined;
  // The router's visit and its private sentinel share a position. Distinguish them
  // when deciding whether an in-flight forward has advanced toward the boundary.
  const step = (state: Record<string, unknown> | null) =>
    typeof state?.position === 'number' ? state.position * 2 + (typeof state[MARK] === 'string' ? 1 : 0) : undefined;
  let restoreStep: number | undefined;
  let restorationFinished: Promise<void> | undefined;
  let finishRestoration: (() => void) | undefined;
  let restorationTimer: ReturnType<typeof setTimeout> | undefined;
  let navigationSentinel: typeof sentinel;
  let serial = 0;
  let navigation = 0;
  const owner = Math.random().toString(36).slice(2);

  const topLayer = () =>
    layers.reduce<Layer | undefined>(
      (top, layer) => (!top || layer.priority() >= top.priority() ? layer : top),
      undefined,
    );
  function arm() {
    if (
      (!layers.length && !pageBack) ||
      sentinel ||
      cleanup ||
      navigating ||
      handling ||
      visitTimer !== undefined ||
      !canArm()
    )
      return;
    // Reloading a mobile route retains its sentinel in browser history.
    if (typeof browser.history.state?.[MARK] === 'string') {
      sentinel = { token: browser.history.state[MARK], url: browser.location.href };
      return;
    }
    const token = `${owner}:${++serial}`;
    const url = browser.location.href;
    // Preserve every router field, including its position and scroll restoration state. The
    // router does not own this entry: its pop is stopped in capture before its listener runs.
    browser.history.pushState({ ...browser.history.state, [MARK]: token }, '', url);
    sentinel = { token, url };
  }
  function removeSentinel(): Promise<void> {
    if (cleanup) return cleanup.promise;
    if (!sentinel) return Promise.resolve();
    if (browser.location.href !== sentinel.url || browser.history.state?.[MARK] !== sentinel.token) {
      sentinel = undefined;
      return Promise.resolve();
    }
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    const state = { ...browser.history.state };
    delete state[MARK];
    cleanup = { promise, resolve, url: browser.location.href, state };
    // One task's grace: a window dismissed by choosing something in it (the phone's menu, a link
    // inside a card) starts a navigation in the same click. A pop delivered while the router is
    // on its way reads as a rival navigation and the router drops the push - every chat-bar tab
    // went dead behind a menu that had been opened once. A navigation that starts first takes the
    // entry over (beforeNavigation abandons it) and this pop is cancelled.
    if (handling || (nativeSwipe && navigating)) browser.history.back();
    else
      queuedPop = setTimeout(() => {
        queuedPop = undefined;
        if (cleanup) browser.history.back();
      }, 0);
    return promise;
  }
  browser.addEventListener(
    'popstate',
    (event) => {
      if (visitTimer !== undefined) {
        clearTimeout(visitTimer);
        visitTimer = undefined;
        // A push from a mobile page can leave its private boundary in history. Reuse
        // that entry on return instead of pushing a duplicate above the restored page.
        const token = event.state?.[MARK];
        sentinel = typeof token === 'string' ? { token, url: browser.location.href } : undefined;
        return; // the router owns this pop
      }
      if (restoring && event.state?.[MARK] === sentinel?.token) {
        event.stopImmediatePropagation();
        const action = restoring;
        restoring = undefined;
        handling = true;
        try {
          action();
        } finally {
          handling = false;
          clearTimeout(restorationTimer);
          finishRestoration?.();
          finishRestoration = undefined;
          restorationFinished = undefined;
        }
        return;
      }
      if (restoring) {
        // Native Back can queue another pop before the first forward completes. Keep
        // the original action and promise: a route guard may already be awaiting it.
        event.stopImmediatePropagation();
        const current = step(event.state);
        // A second Back (or a duplicate notification) is not completion of the
        // first forward. Queue another forward only after that first one advances.
        if (current === undefined || restoreStep === undefined || current > restoreStep) browser.history.forward();
        restoreStep = current;
        return;
      }
      if (!sentinel || event.state?.[MARK] === sentinel.token) {
        const waiting = cleanup;
        cleanup = undefined;
        waiting?.resolve();
        return;
      }
      event.stopImmediatePropagation();
      const pending = cleanup;
      cleanup = undefined;
      if (pending) {
        // A parent-route replacement can leave the boundary over an older URL. Removing
        // it must keep the visible route (including when resizing back to desktop).
        if (browser.location.href !== pending.url) browser.history.replaceState(pending.state, '', pending.url);
        sentinel = undefined;
        pending.resolve();
        arm();
        return;
      }
      // On iOS the gesture has already revealed the page under this window.
      // Consume its entry in place rather than bouncing forward and back again.
      // A nested or vetoed window still needs a boundary after its close handler.
      if (nativeSwipe && browser.location.href === sentinel.url) {
        sentinel = undefined;
        try {
          topLayer()?.close();
        } finally {
          queueMicrotask(arm);
        }
        return;
      }
      // Reuse the boundary already in forward history. Pushing a replacement after a Back
      // makes Chromium mark all this document's entries skippable by its native Back UI.
      // Restore before invoking the handler, so route replacements cannot race the traversal.
      const top = topLayer();
      restoring = () => {
        if (top) {
          if (layers.includes(top)) top.close();
        } else if (!layers.length) pageBack?.();
      };
      restorationFinished = new Promise<void>((resolve) => {
        finishRestoration = resolve;
      });
      // A browser may drop forward() after external history changes. Never strand a route guard.
      restorationTimer = setTimeout(() => {
        const action = restoring;
        restoring = undefined;
        sentinel = undefined;
        handling = true;
        try {
          action?.();
        } finally {
          handling = false;
          finishRestoration?.();
          finishRestoration = undefined;
          restorationFinished = undefined;
          queueMicrotask(arm);
        }
      }, 1000);
      restoreStep = step(event.state);
      browser.history.forward();
    },
    true,
  );

  return {
    backToVisit(routerBack: () => void, skipBoundary: () => void) {
      if (visitTimer !== undefined) return;
      if (!sentinel || browser.history.state?.[MARK] !== sentinel.token) {
        routerBack();
        return;
      }
      // [previous visit, current visit, current sentinel]. Calling back() once
      // would only dismiss/re-arm the current boundary, not traverse to the visit.
      // history.go(-2) is a no-op on a direct visit without an earlier entry.
      // Release just the pending traversal; don't manufacture a route or a second boundary.
      visitTimer = setTimeout(() => {
        visitTimer = undefined;
        arm(); // Navigation may have replaced the original boundary while the timer was pending.
      }, 1000);
      try {
        skipBoundary();
      } catch (error) {
        clearTimeout(visitTimer);
        visitTimer = undefined;
        throw error;
      }
    },
    // Android delivers Back before the WebView traverses any history. Dispatch directly:
    // canGoBack() is not an application exit policy (especially before the first tap).
    systemBack(fallback: () => void) {
      if (navigating || restoring || visitTimer !== undefined) return;
      const top = topLayer();
      if (top) top.close();
      else fallback();
    },
    // Keyboard Back uses the same owners and guards without traversing browser history.
    // Keep its page callback separate: desktop navigation must not arm a mobile sentinel.
    setKeyboardPageBack(handler: (() => unknown) | undefined) {
      keyboardPageBack = handler;
    },
    keyboardBack(pageOnly = false) {
      const top = pageOnly ? undefined : topLayer();
      if (top) top.close();
      else keyboardPageBack?.();
    },
    // The page boundary uses the same history entry as local dialogs. It is not a dialog:
    // route changes must not invoke it as part of dismissing the previous page's windows.
    setPageBack(handler: (() => unknown) | undefined) {
      // WebKit previews the preceding history item while the finger is down.
      // A page sentinel would show the current page and swallow the real visit.
      if (nativeSwipe) return;
      pageBack = handler;
      if (handler) arm();
      else if (!layers.length) void removeSentinel();
    },
    async releasePageBoundary() {
      pageBack = undefined;
      const hadBoundary = !!sentinel;
      await removeSentinel();
      return hadBoundary;
    },
    add(close: () => unknown, priority: () => number = () => 60) {
      // A window opening before a dismissal's pop has gone out keeps the entry the stack is on:
      // the sentinel is still wanted, so the queued removal is called off.
      if (queuedPop !== undefined) {
        clearTimeout(queuedPop);
        queuedPop = undefined;
        const waiting = cleanup;
        cleanup = undefined;
        waiting?.resolve();
      }
      const layer = { close, priority };
      layers.push(layer);
      arm();
      return () => {
        const index = layers.indexOf(layer);
        if (index < 0) return;
        layers.splice(index, 1);
        if (!layers.length && !pageBack) void removeSentinel();
      };
    },
    async beforeNavigation() {
      if (restorationFinished) await restorationFinished;
      const ticket = ++navigation;
      navigating ??= [...layers];
      // A link chosen inside a window must not leave a duplicate of its source
      // behind. Consume the local pop before Vue Router commits the new URL.
      if (nativeSwipe && sentinel) {
        await removeSentinel();
        return ticket;
      }
      // Do not traverse while the router is navigating. A replacement retains the current
      // boundary token; a push creates a new route entry. afterNavigation distinguishes them
      // so replacements after native Back never push an extra entry without activation.
      if (queuedPop !== undefined) {
        clearTimeout(queuedPop);
        queuedPop = undefined;
      }
      const waiting = cleanup;
      cleanup = undefined;
      waiting?.resolve();
      navigationSentinel ??= sentinel;
      sentinel = undefined;
      return ticket;
    },
    afterNavigation(succeeded: boolean, ticket = navigation, preserve = false) {
      if (!navigating || ticket !== navigation) return;
      if (navigationSentinel && browser.history.state?.[MARK] === navigationSentinel.token) {
        sentinel = { ...navigationSentinel, url: browser.location.href };
      }
      navigationSentinel = undefined;
      const previous = navigating;
      if (succeeded && !preserve) {
        // A link deliberately chosen inside a window can still navigate. Do not leave its
        // local window or an extra history stop behind on the destination page.
        for (const layer of previous.reverse()) {
          const index = layers.indexOf(layer);
          if (index < 0) continue;
          layers.splice(index, 1);
          layer.close();
        }
      }
      navigating = undefined;
      if (!layers.length && !pageBack) sentinel = undefined;
      arm();
    },
  };
}

export type BackLayers = ReturnType<typeof createBackLayers>;
let shared: BackLayers | undefined;
export const setBackLayers = (value: BackLayers) => {
  shared = value;
};
export const backLayers = () => shared;
