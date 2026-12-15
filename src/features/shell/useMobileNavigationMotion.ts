import { isIosTraversal } from './iosNavigation.ts';
import { nextTick, onBeforeUnmount } from 'vue';
import { useRouter, type RouteLocationNormalized } from 'vue-router';
import { MOBILE_QUERY } from '../../ui/composables/useMedia.ts';
import { observeReducedMotion, prefersReducedMotion, REDUCED_FADE_MS } from '../../ui/motion/reducedMotion.ts';
import { isSilentRestoreNavigation } from './lastConversation.ts';

// Enter deeper pages from the right; reveal parents from the left.
// Animate the mounted page so cached scroll positions and forms stay intact.
export function useMobileNavigationMotion() {
  const router = useRouter();
  const animations = new Set<Animation>();
  let revision = 0;
  function depth(route: RouteLocationNormalized) {
    if (route.meta.section === 'settings') return route.query.section ? 4 : 3;
    if (route.params.id) return 2;
    if (route.name === 'new-chat') return 2;
    if (route.name === 'sessions') return 0;
    return 1;
  }
  function stop() {
    for (const animation of animations) animation.cancel();
    animations.clear();
  }
  const stopObserving = observeReducedMotion((reduced) => {
    if (reduced) stop();
  });
  const remove = router.afterEach(async (to, from, failure) => {
    const current = ++revision;
    stop();
    if (
      failure ||
      isIosTraversal(to) ||
      isSilentRestoreNavigation(to) ||
      to.fullPath === from.fullPath ||
      (to.params.id && from.params.id && to.params.id === from.params.id) ||
      !matchMedia(MOBILE_QUERY).matches
    )
      return;
    await nextTick();
    if (current !== revision) return;
    if (depth(to) === depth(from)) return;
    // All sessions opens out of the home page's recent rows instead (useRecentsExpansion).
    if ([to.name, from.name].every((name) => name === 'sessions' || name === 'all-sessions')) return;
    const distance = depth(to) > depth(from) ? 24 : -24;
    const reduced = prefersReducedMotion();
    const nodes =
      to.meta.section === 'settings'
        ? document.querySelectorAll<HTMLElement>(to.query.section ? '.settings-detail' : '.settings-sidebar')
        : document.querySelectorAll<HTMLElement>('.main-col > .route-page');
    for (const node of nodes) {
      if (!node.getClientRects().length) continue;
      const animation = node.animate(
        reduced
          ? [{ opacity: 0.4 }, { opacity: 1 }]
          : [
              { opacity: 0.4, transform: `translateX(${distance}px)` },
              { opacity: 1, transform: 'translateX(0)' },
            ],
        { duration: reduced ? REDUCED_FADE_MS : 180, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
      animations.add(animation);
      animation.oncancel = () => animations.delete(animation);
      animation.onfinish = () => {
        animations.delete(animation);
        animation.cancel();
      };
    }
  });
  onBeforeUnmount(() => {
    revision++;
    remove();
    stopObserving();
    stop();
  });
}
