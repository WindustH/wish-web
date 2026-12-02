import { shallowRef } from 'vue';
import type { BusyEntry } from '../../core/api/types.ts';

export const busyMessage = 'session has running work; stop it before deleting';
const groupMessage = 'session has subagents; archive the group instead';
export interface DeleteTarget {
  id: string;
  name: string;
}
export function classifyDeleteFailure(f: { status: number; error: string; details?: unknown }) {
  if (f.status === 409 && f.error === groupMessage) return { kind: 'group' } as const;
  if (f.status !== 409 || f.error !== busyMessage) return { kind: 'other' } as const;
  const value = (f.details as { busy?: unknown } | null)?.busy;
  const entries: BusyEntry[] = Array.isArray(value)
    ? value.filter(
        (e): e is BusyEntry =>
          !!e &&
          ['task', 'run', 'terminal', 'browser'].includes(e.kind) &&
          typeof e.id === 'string' &&
          typeof e.label === 'string',
      )
    : [];
  // Core caps each kind at 32 entries. Count the overflow even if its label is outside the preview.
  const counts = new Map<string, number>();
  let extra = Math.max(0, entries.length - 3);
  for (const entry of entries) {
    const count = (counts.get(entry.kind) ?? 0) + 1;
    counts.set(entry.kind, count);
    if (count === 32) extra += Number(entry.label.match(/ \+(\d+) more$/)?.[1] ?? 0);
  }
  return { kind: 'busy', entries: entries.slice(0, 3), extra } as const;
}
export interface BusyDeletePrompt {
  succeeded: number;
  targets: (DeleteTarget & { entries: BusyEntry[]; extra: number })[];
  batch: boolean;
  retry: () => void;
}
// Confirmations outlive optimistic list rows. Keep independent operations separate: a
// changing selection or a second deletion must never expand an already displayed force scope.
export const busyDeletePrompts = shallowRef<BusyDeletePrompt[]>([]);
export function respondBusy(prompt: BusyDeletePrompt, force: boolean) {
  if (busyDeletePrompts.value[0] !== prompt) return;
  busyDeletePrompts.value = busyDeletePrompts.value.slice(1);
  if (force) prompt.retry();
}
