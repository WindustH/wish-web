import { openNotifications } from './toast.ts';
import type { Directive } from 'vue';

// Only the app's non-scrolling title bars opt in. Never claim a transcript scroll,
// an OS edge gesture or a two-finger workspace shortcut.
export const vNotificationPull: Directive<HTMLElement> = {
  mounted(bar) {
    bar.style.touchAction = 'pan-x pinch-zoom';
    let start: Touch | undefined;
    bar.addEventListener(
      'touchstart',
      (event) => {
        start = event.touches.length === 1 ? event.touches[0] : undefined;
      },
      { passive: true },
    );
    bar.addEventListener(
      'touchcancel',
      () => {
        start = undefined;
      },
      { passive: true },
    );
    bar.addEventListener(
      'touchend',
      (event) => {
        const first = start;
        start = undefined;
        const end = event.changedTouches[0];
        if (!first || !end || event.touches.length || first.identifier !== end.identifier) return;
        const dy = end.clientY - first.clientY;
        if (dy > 52 && dy > Math.abs(end.clientX - first.clientX) * 1.5) openNotifications();
      },
      { passive: true },
    );
  },
};
