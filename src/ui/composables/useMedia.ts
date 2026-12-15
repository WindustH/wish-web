import { ref, onScopeDispose } from 'vue';
import { cfg } from '../../core/config.ts';

/** Reactive matchMedia — disposes the listener with its owner scope. */
export function useMedia(query: string) {
  const mq = matchMedia(query);
  const matches = ref(mq.matches);
  const fn = () => {
    matches.value = mq.matches;
  };
  mq.addEventListener('change', fn);
  onScopeDispose(() => mq.removeEventListener('change', fn));
  return matches;
}

/** The phone layout: narrower than the two-pane desktop shell. */
export const MOBILE_QUERY = `(max-width: ${cfg.breakpoints.desktop - 1}px)`;

// All panes must cross the breakpoint in one Vue update. In particular,
// WebKit can deliver individual MediaQueryList events on different frames.
const mobile = ref(false);
let query: MediaQueryList | undefined;
let owners = 0;
export function refreshMobileLayout() {
  if (query) mobile.value = query.matches;
}
export function useIsMobile() {
  if (!owners++) {
    query = matchMedia(MOBILE_QUERY);
    query.addEventListener('change', refreshMobileLayout);
    refreshMobileLayout();
  }
  onScopeDispose(() => {
    if (--owners) return;
    query?.removeEventListener('change', refreshMobileLayout);
    query = undefined;
  });
  return mobile;
}
