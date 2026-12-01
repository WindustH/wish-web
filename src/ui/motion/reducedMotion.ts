import { onScopeDispose, ref } from 'vue';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
// Keep JS opacity/colour feedback in step with --dur-reduced in tokens.css.
export const REDUCED_FADE_MS = 120;

/** Whether the user has asked for less motion, as of now. False where there is no window to ask. */
export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia(REDUCED_MOTION_QUERY).matches;

export function observeReducedMotion(changed: (reduced: boolean) => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const query = matchMedia(REDUCED_MOTION_QUERY);
  const onChange = (event: MediaQueryListEvent) => changed(event.matches);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** For mounted motion owners that also respond to live preference changes. */
export function useReducedMotion() {
  const reduced = ref(prefersReducedMotion());
  onScopeDispose(observeReducedMotion((matches) => (reduced.value = matches)));
  return reduced;
}
