import { computed, watch, type Ref } from 'vue';
import { WebError } from '../../core/errors.ts';
import { useModelCatalog } from '../../domain/providers/useModelCatalog.ts';
import type { ModelSelection } from './useSessionSelection.ts';
import { resolvedEffort } from './reasoningLabels.ts';

// Warm the selectors from the active conversation. Both effort surfaces use the
// same metadata, even when an explicit effort is already shown on the chip.
export function useModelMetadata(selection: Readonly<Ref<ModelSelection | null | undefined>>, revalidate = false) {
  const catalog = useModelCatalog(false);
  watch(
    [() => selection.value?.provider, () => selection.value?.model],
    ([provider, model]) => {
      if (provider && model) void (revalidate ? catalog.reload() : catalog.ensure());
    },
    { immediate: true },
  );
  const group = computed(() => catalog.groups.value.find((item) => item.provider.id === selection.value?.provider));
  const metadata = computed(() => group.value?.models.find((item) => item.id === selection.value?.model));
  const providerEfforts = computed(() => group.value?.provider.reasoning_efforts ?? {});
  const busy = computed(() => !!selection.value && (group.value ? group.value.loading : catalog.pending.value));
  const error = computed(() => {
    if (!selection.value?.model || busy.value) return;
    if (group.value) return group.value.error;
    return catalog.error.value ?? new WebError('web.model_provider_required', 'Provider is unavailable');
  });
  return { metadata, providerEfforts, busy, error, reload: catalog.reload };
}

export function useResolvedEffort(selection: Readonly<Ref<ModelSelection | null | undefined>>) {
  const { metadata, providerEfforts, busy, error } = useModelMetadata(selection);
  const effort = computed(() => {
    if (selection.value?.reasoning_effort) return selection.value.reasoning_effort;
    if (!selection.value?.model || busy.value || (error.value && !metadata.value)) return;
    return resolvedEffort(undefined, metadata.value, providerEfforts.value);
  });
  return { effort, error };
}
