// Banners are transient. The notification shade keeps ongoing work and a bounded,
// connection-local history of results, never old action closures or file data.
import { computed, shallowRef, watch } from 'vue';
import { bus } from '../core/bus.ts';
import { getConnectionScope } from '../core/connectionScope.ts';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface Notice {
  id: number;
  text: string;
  sessionId?: string;
  tone?: ToastTone;
  icon?: string;
  detail?: string;
}
export interface ToastItem extends Notice {
  persistent?: boolean;
  actions?: { label: string; run: () => unknown }[];
  onDismiss?: () => void;
  action?: { label: string; run: () => void; keepOpen?: boolean };
  /** 0–100; null means that the total isn't known yet. */
  progress?: number | null;
}
const items = shallowRef<ToastItem[]>([]);
export const ongoing = shallowRef<ToastItem[]>([]);
export type RecentNotice = Notice & { at: number };
export const recent = shallowRef<RecentNotice[]>([]);
export const notificationsOpen = shallowRef(false);
const seen = shallowRef(0);
let seq = 0;
export const unread = computed(() => recent.value.filter((item) => item.id > seen.value).length);

function remember({ id, text, detail, sessionId, icon, tone }: Notice) {
  const entry = { id, text, detail, sessionId, icon, tone, at: Date.now() };
  recent.value = [
    entry,
    ...recent.value.filter(
      (n) => n.text !== text || n.detail !== detail || n.sessionId !== sessionId || n.tone !== tone,
    ),
  ].slice(0, 40);
  if (notificationsOpen.value) seen.value = id;
}

export function recordNotice(notice: Omit<Notice, 'id'>) {
  remember({ ...notice, id: ++seq });
}

export function toast(text: string, options: Omit<ToastItem, 'id' | 'text'> = {}) {
  const item = { id: ++seq, text, ...options };
  // Don't fill the shade with acknowledgements like “Copied”, or replay ephemeral actions.
  const keep =
    !item.persistent &&
    (item.sessionId || item.tone === 'error' || item.tone === 'warning' || item.icon === 'download');
  if (keep) remember(item);
  if (!keep || !notificationsOpen.value) items.value = [...items.value, item];
  return item.id;
}

/** A banner can expire or be swiped away without affecting its operation. */
export function startActivity(text: string, icon: string, detail: string) {
  let item: ToastItem = { id: ++seq, text, icon, detail, progress: null };
  ongoing.value = [item, ...ongoing.value];
  if (!notificationsOpen.value) items.value = [...items.value, item];
  return {
    update(progress: number | null, detail: string) {
      if (!ongoing.value.includes(item)) return;
      const next = { ...item, progress, detail };
      ongoing.value = ongoing.value.map((row) => (row === item ? next : row));
      if (items.value.includes(item)) items.value = items.value.map((row) => (row === item ? next : row));
      item = next;
    },
    finish(result?: Pick<Notice, 'text' | 'detail' | 'tone'>) {
      if (!ongoing.value.includes(item)) return;
      ongoing.value = ongoing.value.filter((row) => row !== item);
      dismissToast(item.id);
      if (result) toast(result.text, { icon, detail: result.detail, tone: result.tone });
    },
  };
}

export function openNotifications() {
  seen.value = seq;
  notificationsOpen.value = true;
  items.value = items.value.filter(
    (item) => item.progress === undefined && !recent.value.some((n) => n.id === item.id),
  );
}
// Only explicit activation consumes the record. An expired banner is still readable.
export function consumeNotification(id: number) {
  clearNotifications(id);
  dismissToast(id);
}
export function clearNotifications(id?: number) {
  recent.value = id === undefined ? [] : recent.value.filter((n) => n.id !== id);
}
export function resetNotifications() {
  notificationsOpen.value = false;
  clearNotifications();
  ongoing.value = [];
  dismissAllToasts();
}
watch(getConnectionScope, resetNotifications, { flush: 'sync' });
bus.on('tombstone.session', ({ id }) => {
  recent.value = recent.value.filter((item) => item.sessionId !== id);
  items.value = items.value.filter((item) => item.sessionId !== id);
});

export function dismissAllToasts() {
  const removed = items.value;
  const dismissed = new Set(removed.map((item) => item.id));
  recent.value = recent.value.filter((item) => !dismissed.has(item.id));
  items.value = [];
  for (const item of removed) item.onDismiss?.();
}

export function dismissToast(id: number, byUser = false) {
  if (byUser) clearNotifications(id);
  const item = byUser ? items.value.find((x) => x.id === id) : undefined;
  items.value = items.value.filter((item) => item.id !== id);
  item?.onDismiss?.();
}

bus.on('notice', (notice) => {
  if (typeof notice === 'string') toast(notice);
  else toast(notice.text, { tone: notice.tone });
});

export function useToasts() {
  return items;
}
