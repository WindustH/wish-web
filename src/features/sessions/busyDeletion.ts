import { shallowRef } from 'vue';
import type { BusyEntry } from '../../core/api/types.ts';

export interface DeleteTarget {
  id: string;
  name: string;
}

function isBusyEntry(row: unknown): row is BusyEntry {
  const e = row as Partial<BusyEntry> | null;
  return (
    !!e &&
    typeof e.id === 'string' &&
    typeof e.label === 'string' &&
    ['task', 'run', 'terminal', 'browser'].includes(e.kind ?? '')
  );
}

export function busySummary<T extends BusyEntry>(value: unknown, isEntry: (row: unknown) => row is T) {
  const summary = value as { busy?: unknown; busy_omitted?: number } | null | undefined;
  const entries = summary?.busy,
    omitted = summary?.busy_omitted;
  if (
    !Array.isArray(entries) ||
    !entries.every(isEntry) ||
    typeof omitted !== 'number' ||
    !Number.isSafeInteger(omitted) ||
    omitted < 0 ||
    !Number.isSafeInteger(entries.length + omitted)
  )
    return;
  return { entries, omitted };
}

export function classifyDeleteFailure(f: { status: number; code?: unknown; details?: unknown }) {
  if (f.status !== 409) return { kind: 'other' } as const;
  if (f.code === 'session.has_subagents') return { kind: 'group' } as const;
  if (f.code !== 'session.running_work') return { kind: 'other' } as const;
  const summary = busySummary(f.details, isBusyEntry);
  // Without a usable summary do not offer to interrupt unseen work.
  if (!summary?.entries.length) return { kind: 'other' } as const;
  return {
    kind: 'busy',
    entries: summary.entries.slice(0, 3),
    extra: Math.max(0, summary.entries.length - 3) + summary.omitted,
  } as const;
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
