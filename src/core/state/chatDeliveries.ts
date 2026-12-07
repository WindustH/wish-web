import { shallowRef, type ShallowRef } from 'vue';
import * as api from '../api/endpoints.ts';
import { isApiError } from '../api/client.ts';
import type { EndpointOptions, QueuedDelivery } from '../api/endpoints.ts';
// Owns only the durable queue view. Message submission belongs to pendingMessages.
export function createChatDeliveries({
  sessionId,
  options,
  scheduleRefresh,
  requests = api,
}: {
  sessionId: ShallowRef<string | null>;
  options: () => EndpointOptions;
  scheduleRefresh: () => void;
  requests?: Pick<typeof api, 'deliveriesList' | 'moveQueuedInput' | 'cancelQueuedInput'>;
}) {
  const deliveries = shallowRef<QueuedDelivery[]>([]);

  let generation = 0;
  let deliveriesVersion = 0;
  const cancelling = new Set<string>();
  const current = (own: number) => own === generation;
  function reset() {
    generation++;
    deliveriesVersion++;
    cancelling.clear();
    deliveries.value = [];
  }
  async function refreshDeliveries(): Promise<void> {
    const own = generation;
    const version = ++deliveriesVersion;
    const id = sessionId.value;
    if (!id) return;

    try {
      const page = await requests.deliveriesList(id, { limit: 50 }, options());
      if (current(own) && version === deliveriesVersion) {
        deliveries.value = page.items.filter((item) => !cancelling.has(item.id));
      }
    } catch (cause) {
      if (current(own) && version === deliveriesVersion) throw cause;
    }
  }

  async function moveQueued(id: string, before: string | null): Promise<void> {
    const own = generation;
    const session = sessionId.value;
    if (!session) return;
    try {
      await requests.moveQueuedInput(session, id, before);
    } finally {
      if (current(own)) await refreshDeliveries().catch(scheduleRefresh);
    }
  }

  async function cancelQueued(id: string, { optimistic = false } = {}): Promise<boolean> {
    const own = generation;
    const session = sessionId.value;
    if (!session || cancelling.has(id)) return false;
    const index = deliveries.value.findIndex((item) => item.id === id);
    const item = deliveries.value[index];
    if (optimistic) {
      cancelling.add(id);
      deliveries.value = deliveries.value.filter((item) => item.id !== id);
    }
    let removed = false;
    try {
      await requests.cancelQueuedInput(session, id);
      removed = true;
      return current(own);
    } catch (cause) {
      if (isApiError(cause, 'input.delivery_consumed', 409)) {
        removed = true;
        return false;
      }
      throw cause;
    } finally {
      if (current(own)) {
        cancelling.delete(id);
        deliveriesVersion++;
        if (removed) deliveries.value = deliveries.value.filter((item) => item.id !== id);
        else if (optimistic && item && !deliveries.value.some((item) => item.id === id)) {
          const restored = [...deliveries.value];
          restored.splice(index, 0, item);
          deliveries.value = restored;
        }
      }
    }
  }

  return { deliveries, refreshDeliveries, moveQueued, cancelQueued, reset };
}
