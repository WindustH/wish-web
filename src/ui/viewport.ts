import { MOBILE_QUERY, refreshMobileLayout } from './composables/useMedia.ts';

/** Keep the app and its portalled sheets inside the visible (keyboard-sized) viewport.
 * Do not change the layout in response to pinch zoom, or scroll any inner panel.
 */
export function installViewport(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const root = document.documentElement;
  const touch = matchMedia('(any-pointer: coarse)');
  const phone = matchMedia(MOBILE_QUERY);
  let restingWidth = 0,
    restingHeight = 0;
  let frame = 0;
  let timer = 0;
  let until = 0;
  let lastEvent = 0;
  let pageHidden = false;
  let rotatingUntil = 0;

  function update() {
    frame = 0;
    clearTimeout(timer);
    if (pageHidden || document.hidden) return;
    const width = root.clientWidth;
    if (restingWidth && width !== restingWidth) rotate();
    if (performance.now() < rotatingUntil) refreshMobileLayout();
    const layout = root.clientHeight;
    const visible = viewport!.height;
    // On rotation iPadOS can briefly report the old scale, zero height or
    // the previous orientation's visual viewport. Do not pin that old size.
    if (Math.abs(viewport!.scale - 1) > 0.01 || visible <= 0 || layout <= 0) {
      if (performance.now() < rotatingUntil) timer = window.setTimeout(schedule, 100);
      return;
    }
    const height = visible >= layout - 1 ? layout : visible;
    const hidden = Math.max(0, layout - height);
    const editing = document.activeElement?.matches(
      'input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, [contenteditable]:not([contenteditable=false])',
    );
    // Android can resize the layout itself (hidden stays zero), whereas a browser
    // may only shorten the visual viewport. Remember the unoccluded size across
    // focus changes and the closing animation, never across a rotation.
    const mobile = phone.matches || touch.matches;
    if (
      !mobile ||
      width !== restingWidth ||
      height >= restingHeight ||
      (!editing && !root.classList.contains('ime-resized'))
    ) {
      restingHeight = height;
      restingWidth = width;
    }
    const reduction = Math.max(0, restingHeight - height);
    root.classList.toggle('ime-resized', reduction > 1);
    root.classList.toggle('ime-tall-page', reduction > 1 && restingHeight > 500);
    root.style.setProperty('--ime-reduction', `${reduction}px`);
    root.style.setProperty('--resting-height', `${restingHeight}px`);
    // Blur is not dismissal: the keyboard can still be sliding out. Retain the
    // measured insets until it has actually closed, even if focus is now on body.
    const wasOpen = root.classList.contains('keyboard-open');
    const open = hidden > 0 && (wasOpen || (editing && hidden > 80));
    const top = Math.max(0, Math.min(viewport!.offsetTop, hidden));
    root.style.setProperty('--viewport-height', `${height}px`);
    root.style.setProperty('--viewport-top', `${top}px`);
    root.style.setProperty('--viewport-bottom', `${hidden - top}px`);
    root.classList.toggle('keyboard-open', !!open);
    if (touch.matches && !open && (window.scrollX || window.scrollY))
      window.scrollTo({ left: 0, top: 0, behavior: 'instant' });

    const now = performance.now();
    // A notification can precede the geometry it announces. Probe briefly even at
    // full height; while occluded, never mistake repeated keyboard-up samples for
    // convergence. A long-lived keyboard can dismiss silently without blurring.
    if (now < rotatingUntil || (now < until && (hidden > 1 || now - lastEvent < 350)))
      timer = window.setTimeout(schedule, 140);
    else if (open) timer = window.setTimeout(schedule, 750);
  }
  function schedule() {
    if (!pageHidden && !document.hidden && !frame) frame = requestAnimationFrame(update);
  }
  function settle() {
    lastEvent = performance.now();
    until = lastEvent + 4000;
    schedule();
  }
  function reset() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = 0;
    for (const name of ['--viewport-height', '--viewport-top', '--viewport-bottom']) root.style.removeProperty(name);
    root.classList.remove('keyboard-open', 'ime-resized', 'ime-tall-page');
    root.style.removeProperty('--ime-reduction');
    root.style.removeProperty('--resting-height');
    restingWidth = restingHeight = 0;
  }
  function rotate() {
    // Discard stale keyboard offsets even if the scale never returns to 1.
    // CSS 100dvh owns the interim layout; ordinary pinch zoom keeps its pan.
    reset();
    rotatingUntil = performance.now() + 1300;
    settle();
  }
  function visibility() {
    if (document.hidden) reset();
    else settle();
  }
  function hide() {
    pageHidden = true;
    reset();
  }
  function show() {
    pageHidden = false;
    settle();
  }
  function documentScrolled(event: Event) {
    if (event.target === document) schedule();
  }
  viewport.addEventListener('resize', settle);
  viewport.addEventListener('scroll', settle);
  window.addEventListener('resize', settle);
  window.addEventListener('orientationchange', rotate);
  window.screen.orientation?.addEventListener('change', rotate);
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
  document.addEventListener('visibilitychange', visibility);
  document.addEventListener('focusin', settle);
  document.addEventListener('focusout', settle);
  document.addEventListener('scroll', documentScrolled);
  until = performance.now() + 4000;
  update();
  return () => {
    reset();
    viewport.removeEventListener('resize', settle);
    viewport.removeEventListener('scroll', settle);
    window.removeEventListener('resize', settle);
    window.removeEventListener('orientationchange', rotate);
    window.screen.orientation?.removeEventListener('change', rotate);
    window.removeEventListener('pagehide', hide);
    window.removeEventListener('pageshow', show);
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('focusin', settle);
    document.removeEventListener('focusout', settle);
    document.removeEventListener('scroll', documentScrolled);
  };
}
