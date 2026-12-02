import { shallowRef } from 'vue';
import { getConnectionScope } from '../../core/api/client.ts';
import type { MemberBusy, SessionDeletePreview } from '../../core/api/types.ts';
import { busySummary } from './busyDeletion.ts';
export interface TreeDeleteRequest {
  id: string;
  name: string;
  scope: string;
}
export const treeDeleteRequest = shallowRef<TreeDeleteRequest | null>(null);
export function requestTreeDelete(target: { id: string; name?: string }) {
  treeDeleteRequest.value ??= {
    id: target.id,
    name: target.name || target.id.slice(0, 8),
    scope: getConnectionScope(),
  };
}
export function isMemberBusy(row: unknown): row is MemberBusy {
  const b = row as Partial<MemberBusy> | null;
  return (
    !!b &&
    typeof b.session_id === 'string' &&
    typeof b.session_name === 'string' &&
    typeof b.id === 'string' &&
    typeof b.label === 'string' &&
    ['run', 'task', 'terminal', 'browser'].includes(b.kind ?? '')
  );
}
export function validDeletePreview(value: unknown, id: string): value is SessionDeletePreview {
  const p = value as Partial<SessionDeletePreview> | null;
  return (
    !!p &&
    p.root_id === id &&
    typeof p.name === 'string' &&
    typeof p.revision === 'string' &&
    !!p.revision.trim() &&
    typeof p.included_sessions === 'number' &&
    Number.isSafeInteger(p.included_sessions) &&
    p.included_sessions >= 1 &&
    !!busySummary(p, isMemberBusy)
  );
}
