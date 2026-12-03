import { onScopeDispose, watch, type Ref } from 'vue';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { completionSeen } from '../../core/api/endpoints.ts';
import { runAttention } from '../../core/state/runAttention.ts';

export function useCompletionSeen(foreground: Readonly<Ref<string | undefined>>, reconnect: Readonly<Ref<number>>) {
  const pending = new Set<string>();
  watch(foreground, (id) => runAttention.view(id), { flush: 'sync', immediate: true });
  watch(
    [foreground, () => (foreground.value ? runAttention.status(foreground.value).unseen_completion : null), reconnect],
    async ([id, marker]) => {
      if (!id || !marker || foreground.value !== id) return;
      const scope = getConnectionScope();
      const key = JSON.stringify([scope, id, marker.token]);
      if (pending.has(key)) return;
      pending.add(key);
      try {
        await completionSeen(id, marker);
        if (scope === getConnectionScope()) runAttention.acknowledged(id, marker);
      } catch {
        // Keep the authoritative marker. Returning to the conversation or reconnecting tries again.
      } finally {
        pending.delete(key);
      }
    },
    { immediate: true, flush: 'post' },
  );
  onScopeDispose(() => runAttention.view(undefined));
}
