// DOM-free application events. Publishers and subscribers share one payload contract.
import type { LastRun, SessionView } from './api/projections.ts';
import type { UpstreamRetry } from './upstreamRetry.ts';
import type { DisplayFailure } from './api/failures.ts';
import type { LibraryBookmark } from './api/types.ts';
export interface BusEvents {
  'chat.stop-request': string;
  'archives.changed': undefined;
  'session.lifecycles': { ids: string[]; restored: boolean };
  'elicit.changed': { session: string; id: string; revision: number; created: boolean };
  'library.files.changed': { session: string };
  'library.quick-switch': { session: string; open?: boolean };
  'session.command-palette': { open?: boolean; scope?: 'all' | 'sessions' | 'commands' } | undefined;
  'library.bookmarks.changed': { session: string; bookmark?: LibraryBookmark };
  notice: string | { text: string; tone: 'warning' | 'success' | 'error' };
  'session.relationship': { id: string; parent_id: string | null; previous_parent_id?: string | null };
  'upsert.session': { id: string; body: SessionView };
  'tombstone.session': { id: string; parent_id?: string | null };
  'list.changed': Record<string, never> | undefined;
  'sync.snapshot': undefined;
  'connection.denied': undefined;
  'sync.transport-failure': { status?: number };
  'session.retry': { id: string; name: string; retry: UpstreamRetry };
  'session.recovery': { id: string; name: string; attempt: number };
  'session.failed': { id: string; name: string; failure: DisplayFailure };
  'session.run_settled': {
    id: string;
    name: string;
    parent_id?: string | null;
    lastRun: LastRun;
  };
  'session.provider_unavailable': { phase: 'input' | 'run'; failure?: DisplayFailure };
  'configuration.changed': Record<string, never>;
}
type Topic = keyof BusEvents;
type Listener<K extends Topic> = (payload: BusEvents[K]) => void;
// The erased internal representation is never exposed to callers.
const listeners = new Map<Topic, Set<(payload: never) => void>>();
export const bus = {
  on<K extends Topic>(topic: K, fn: Listener<K>) {
    if (!listeners.has(topic)) listeners.set(topic, new Set());
    listeners.get(topic)!.add(fn);
    return () => bus.off(topic, fn);
  },
  off<K extends Topic>(topic: K, fn: Listener<K>) {
    listeners.get(topic)?.delete(fn);
  },
  emit<K extends Topic>(
    topic: K,
    ...args: undefined extends BusEvents[K] ? [payload?: BusEvents[K]] : [payload: BusEvents[K]]
  ) {
    for (const fn of [...(listeners.get(topic) ?? [])]) {
      try {
        fn(args[0] as never);
      } catch (error) {
        console.error(`[bus] ${topic}`, error);
      }
    }
  },
};
