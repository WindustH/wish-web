import { ref, watch } from 'vue';
import type { BrowserShortcut } from '../core/shortcuts.ts';
import { shortcuts } from '../core/state/shortcutsSlice.ts';
import { tr } from '../core/i18n/tr.ts';
import { toast } from './toast.ts';

type LockableKeyboard = { lock(keys: string[]): Promise<void>; unlock(): void };
function keyboard() {
  return (navigator as Navigator & { keyboard?: LockableKeyboard }).keyboard;
}
export const canCaptureTabKeys = () => Boolean(document.fullscreenEnabled && keyboard()?.lock);
export const capturingTabKeys = ref(false);
let requested = false;
let generation = 0;

export function captureCodes(prefs: Record<BrowserShortcut, boolean>): string[] {
  const codes: string[] = [];
  if (prefs.closeTab) codes.push('KeyW');
  if (prefs.newTab || prefs.reopenTab) codes.push('KeyT');
  if (prefs.privateWindow) codes.push('KeyN');
  return codes;
}

async function updateLock() {
  if (!requested || document.fullscreenElement !== document.documentElement) return;
  const codes = captureCodes(shortcuts.value.value.blockedBrowser);
  const current = ++generation;
  if (!codes.length) {
    release();
    return;
  }
  try {
    await keyboard()!.lock(codes);
    if (current === generation) capturingTabKeys.value = true;
  } catch {
    if (current !== generation) return;
    release();
    toast(tr('浏览器未授权键盘锁定。', 'The browser did not grant keyboard lock.'), { tone: 'warning' });
  }
}
function release() {
  ++generation;
  if (requested) keyboard()?.unlock();
  requested = false;
  capturingTabKeys.value = false;
}
export async function enterTabCapture() {
  try {
    if (document.fullscreenElement !== document.documentElement) await document.documentElement.requestFullscreen();
    requested = true;
    await updateLock();
  } catch {
    toast(tr('浏览器未允许进入全屏。', 'The browser did not allow fullscreen.'), { tone: 'warning' });
  }
}
export function trackTabCapture() {
  const changed = () => {
    if (document.fullscreenElement !== document.documentElement) release();
  };
  document.addEventListener('fullscreenchange', changed);
  const stop = watch(
    () => captureCodes(shortcuts.value.value.blockedBrowser).join(','),
    () => void updateLock(),
  );
  return () => {
    stop();
    document.removeEventListener('fullscreenchange', changed);
    release();
  };
}
