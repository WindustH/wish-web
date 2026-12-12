import { computed, shallowRef, watch } from 'vue';
import { bus } from '../../core/bus.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import {
  configuredModels,
  readModels,
  readProviders,
  type ModelInfo,
  type ProviderInfo,
} from '../../core/provider-catalog.ts';
import { peekCached, readCached, writeCached } from '../../core/util/responseCache.ts';

export interface ModelGroup {
  provider: ProviderInfo;
  models: ModelInfo[];
  loading: boolean;
  error?: unknown;
}
type Snapshot = Pick<ModelGroup, 'provider' | 'models'>[];
const CACHE_KEY = 'model-catalog';
const WARM_MS = 5 * 60_000;

// One catalog per connection. Closing a picker must not cancel a read shared
// with the next picker, the conversation chip or the start page.
const groups = shallowRef<ModelGroup[]>([]);
const loading = shallowRef(false);
const error = shallowRef<unknown>();
const pending = computed(() => loading.value || groups.value.some((group) => group.loading));
const verified = new Map<string, number>();
let controller: AbortController | undefined;
let inFlight: Promise<void> | undefined;
let checkedAt = 0;

// The API returns ordered JSON. Keep object identity (including the array) on
// unchanged reads so a refresh doesn't reset a flyout, scroll or keyboard choice.
function publish(next: ModelGroup[]) {
  const current = groups.value;
  if (next.length !== current.length || next.some((group, i) => group !== current[i])) groups.value = next;
}
function replace(index: number, next: ModelGroup) {
  const updated = groups.value.slice();
  updated[index] = next;
  groups.value = updated;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function restore(snapshot: Snapshot) {
  groups.value = snapshot.map(({ provider, models }) => ({ provider, models, loading: false }));
  loading.value = false;
}

async function refresh(signal: AbortSignal, cold: boolean) {
  if (cold) {
    const cached = peekCached<Snapshot>(CACHE_KEY);
    if (cached) restore(cached);
    else {
      loading.value = true;
      void readCached<Snapshot>(CACHE_KEY).then((snapshot) => {
        if (!snapshot || signal.aborted) return;
        if (loading.value) restore(snapshot);
        // Local storage can finish after /providers but before its remote models.
        else
          publish(
            groups.value.map((group) => {
              if (!group.loading) return group;
              const item = snapshot.find((row) => row.provider.id === group.provider.id);
              return item && same(item.provider, group.provider)
                ? { ...group, models: item.models, loading: false }
                : group;
            }),
          );
      });
    }
  }
  try {
    const providers = await readProviders(signal);
    if (signal.aborted) return;
    const previous = new Map(groups.value.map((group) => [group.provider.id, group]));
    const initial = providers.map((provider) => {
      const old = previous.get(provider.id);
      if (old && same(provider, old.provider)) return old;
      verified.delete(provider.id);
      // Keep the previous rows during metadata changes. Replace them atomically
      // with the complete result instead of briefly showing just local overrides.
      if (old && !old.loading && provider.model_catalog_available && old.provider.model_list === provider.model_list) {
        return { ...old, provider };
      }
      return { provider, models: configuredModels(provider), loading: provider.model_catalog_available };
    });
    publish(initial);
    error.value = undefined;
    loading.value = false;
    await Promise.all(
      providers.map(async (provider, index) => {
        try {
          const models = await readModels(provider, signal);
          if (signal.aborted) return;
          verified.set(provider.id, Date.now());
          const current = groups.value[index];
          if (!current.loading && !current.error && same(current.models, models)) return;
          replace(index, { provider, models, loading: false });
        } catch (cause) {
          if (signal.aborted) return;
          const current = groups.value[index];
          replace(index, { ...current, loading: false, error: cause });
        }
      }),
    );
    if (signal.aborted) return;
    checkedAt = Date.now();
    // Do not let one unavailable provider discard successful reads from others.
    const good = groups.value.filter((group) => !group.error || group.models.length);
    if (good.length || !providers.length) {
      writeCached(
        CACHE_KEY,
        good.map(({ provider, models }) => ({ provider, models })),
      );
    }
  } catch (cause) {
    if (!signal.aborted) error.value = cause;
  } finally {
    if (!signal.aborted) {
      loading.value = false;
      inFlight = undefined;
    }
  }
}

function reload() {
  if (inFlight) return inFlight;
  const cold = !controller;
  controller = new AbortController();
  return (inFlight = refresh(controller.signal, cold));
}
function ensure() {
  if (!checkedAt || Date.now() - checkedAt >= WARM_MS) return reload();
}
function invalidate() {
  controller?.abort();
  inFlight = undefined;
  checkedAt = 0;
  verified.clear();
}
watch(
  getConnectionScope,
  () => {
    invalidate();
    controller = undefined;
    groups.value = [];
    loading.value = false;
    error.value = undefined;
  },
  { flush: 'sync' },
);
bus.on('configuration.changed', () => {
  if (!controller) return;
  invalidate();
  void reload();
});

// A persisted row is display data, not proof that a configured ID was returned
// upstream. Only reuse live, exact catalog hits or explicitly configured IDs.
export function verifiedChoice(providerId: string, modelId: string) {
  const at = verified.get(providerId);
  if (!at || Date.now() - at >= WARM_MS) return;
  const group = groups.value.find((item) => item.provider.id === providerId);
  const model = group?.models.find((item) => item.id === modelId);
  if (!group || !model || (group.provider.model_list && model.source !== 'catalog' && !model.custom_model_id)) return;
  return { provider: group.provider, model };
}

export function useModelCatalog(immediate = true) {
  if (immediate) void ensure();
  return { groups, pending, error, ensure, reload };
}
