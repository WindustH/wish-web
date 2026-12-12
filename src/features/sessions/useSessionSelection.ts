import { computed, onScopeDispose, ref, shallowReactive, shallowRef, watch, watchEffect, type Ref } from 'vue';
import { isApiError } from '../../core/api/client.ts';
import * as api from '../../core/api/endpoints.ts';
import { verifiedChoice } from '../../domain/providers/useModelCatalog.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { toast } from '../../ui/toast.ts';

export interface ModelSelection {
  provider: string;
  model: string;
  reasoning_effort?: string;
}
interface SelectionSnapshot extends ModelSelection {
  revision: number;
  running?: boolean;
}
const changes = shallowReactive(new Map<string, ModelSelection>());
export const sessionSelectionChange = (id: string | undefined) => (id ? changes.get(id) : undefined);

// Both selectors share the same revision/ownership rules, but save only their
// own fields. Late responses cannot update another conversation or dialog.
export function useSessionSelection(
  sessionId: Ref<string | undefined>,
  local?: Ref<ModelSelection | undefined>,
  select?: (value: ModelSelection) => void,
) {
  const snapshot = shallowRef<SelectionSnapshot>();
  const loading = ref(false);
  const saving = computed(() => !!sessionSelectionChange(sessionId.value));
  const error = shallowRef<unknown>();
  const conflict = computed(() => isApiError(error.value, 'session.changed', 409));
  let generation = 0;
  let controller: AbortController;
  const owns = (gen: number, id: string) => gen === generation && id === sessionId.value && id === chat.sessionId.value;
  async function reload() {
    controller?.abort();
    controller = new AbortController();
    const gen = ++generation,
      id = sessionId.value;
    loading.value = false;
    error.value = undefined;
    if (local?.value) {
      snapshot.value = { ...local.value, revision: 0 };
      return;
    }
    if (!id) throw new Error('Selection requires a session or a draft');
    snapshot.value = chat.snapshot.value?.id === id ? chat.snapshot.value : undefined;
    loading.value = !snapshot.value;
    try {
      const next = await api.sessionGet(id, { signal: controller.signal });
      if (owns(gen, id) && !controller.signal.aborted && (!snapshot.value || next.revision > snapshot.value.revision)) {
        snapshot.value = next;
        chat.adoptSnapshot(id, next);
      }
    } catch (cause) {
      if (owns(gen, id) && !controller.signal.aborted && !snapshot.value) error.value = cause;
    } finally {
      if (owns(gen, id)) loading.value = false;
    }
  }
  async function save(body: { provider?: string; model?: string; reasoning_effort?: string }) {
    if (loading.value || saving.value || !snapshot.value) return false;
    if (local?.value && select) {
      const next = body.model
        ? { provider: local.value.provider, model: body.model, ...body }
        : { ...local.value, ...body };
      snapshot.value = { ...next, revision: 0 };
      select(next);
      return true;
    }
    const id = sessionId.value;
    if (!id || id !== chat.sessionId.value) return false;
    controller.abort(); // A late opening read cannot undo the optimistic selection.
    const gen = generation;
    const previous = snapshot.value;
    const { provider, model, reasoning_effort, revision } = previous;
    const selection: ModelSelection = {
      provider,
      model,
      reasoning_effort: body.model ? undefined : reasoning_effort,
      ...body,
    };
    snapshot.value = { ...previous, ...selection };
    changes.set(id, selection);
    error.value = undefined;
    void commit(id, gen, body, revision, previous);
    return true;
  }
  async function commit(
    id: string,
    gen: number,
    body: Parameters<typeof api.sessionUpdateModel>[1],
    revision: number,
    previous: SelectionSnapshot,
  ) {
    try {
      const next = await api.sessionUpdateModel(id, body, revision, {
        snapshot: chat.snapshot.value ?? undefined,
        choice: body.model ? verifiedChoice(body.provider ?? previous.provider, body.model) : undefined,
      });
      if (owns(gen, id)) snapshot.value = next;
      if (chat.sessionId.value === id) {
        chat.adoptSnapshot(id, next);
        if (body.model) await chat.reloadCapabilities(verifiedChoice(next.provider, next.model)?.provider);
      }
    } catch (cause) {
      toast(describeError(cause).message, { tone: 'error' });
      if (isApiError(cause, 'session.changed', 409) && chat.sessionId.value === id) {
        void api
          .sessionGet(id)
          .then((current) => {
            chat.adoptSnapshot(id, current);
            if (owns(gen, id)) snapshot.value = current;
          })
          .catch(() => {
            if (owns(gen, id)) snapshot.value = previous;
          });
      } else if (owns(gen, id)) {
        snapshot.value = previous;
      }
    } finally {
      changes.delete(id);
    }
  }
  watch(() => [sessionId.value, local?.value], reload, { immediate: true });
  // Reconcile when a read or save settles, even if the live update arrived while busy.
  watchEffect(() => {
    if (local?.value || saving.value) return;
    const next = chat.snapshot.value;
    if (next && next.id === sessionId.value && (!snapshot.value || next.revision > snapshot.value.revision)) {
      snapshot.value = next;
      loading.value = false;
      error.value = undefined;
    }
  });
  onScopeDispose(() => {
    generation++;
    controller.abort();
  });
  return { snapshot, loading, saving, error, conflict, reload, save };
}
