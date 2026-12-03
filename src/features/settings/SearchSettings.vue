<script setup lang="ts">
import SettingHint from '../../domain/settings/SettingHint.vue';
import type { SettingsConfig } from '../../core/configTypes.ts';
import { serviceOrder } from './serviceOrder.ts';
// The search providers web_search asks, in order, edited in the settings draft.
import { computed, ref, watch } from 'vue';
import { ReorderGroup, ReorderItem, useDragControls } from 'motion-v';
import { useReducedMotion } from '../../ui/motion/reducedMotion.ts';
import { snapReorderDrag, snapReorderLayout } from '../../ui/motion/reorderMotion.ts';
import Icon from '../../ui/components/Icon.vue';
import AddSearchProvider, { type SearchChoice } from './AddSearchProvider.vue';
import SearchProvider, { type SearchProviderConfig } from './SearchProvider.vue';
import type { SearchPreset, SearchProviderStatus } from '../../core/api/endpoints.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { codingPlanAccountPresets, hasAccountCredentials } from '../../domain/settings/accountCompatibility.ts';
import { tr } from '../../core/i18n/tr.ts';
import { uniqueId } from '../../core/util/uniqueId.ts';

const props = defineProps<{
  config: SettingsConfig;
  // Configured model providers, for the searches their subscriptions come with.
  models: { value: string; label: string; brand?: string; preset?: string }[];
  save: () => Promise<boolean>;
  busy: boolean;
  dirty: boolean;
  // What the server knows of each provider; the settings page reads it.
  statuses: Record<string, SearchProviderStatus>;
  statusesKnown: boolean;
  // The search presets, read with the configuration.
  presets: SearchPreset[];
}>();
const emit = defineEmits<{ checked: [] }>();
const isMobile = useIsMobile();

type Search = { order: string[]; providers: Record<string, SearchProviderConfig> };
const search = computed<Search>(() => (props.config.search ??= { order: [], providers: {} }));
// Every provider has a place in the order; the page keeps them together.
watch(
  () => Object.keys(search.value.providers),
  (ids) => {
    const order = search.value.order.filter((id) => ids.includes(id));
    search.value.order = [...order, ...ids.filter((id) => !order.includes(id))];
  },
  { immediate: true },
);
const order = computed({
  get: () => serviceOrder(search.value.order, search.value.providers),
  set: (ids: string[]) => {
    search.value.order = ids;
  },
});
// From the keyboard: one place up or down.
function move(id: string, delta: number) {
  const ids = [...order.value],
    from = ids.indexOf(id),
    to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  order.value = ids;
}

const presetOf = (id: string) => props.presets.find((preset) => preset.id === id);
const lendersFor = (preset?: SearchPreset) =>
  props.models.filter((model) => model.preset && preset?.borrows_from?.includes(model.preset));

const accounts = computed(() =>
  Object.entries(props.config.accounts ?? {}).map(([id, account]) => ({
    value: id,
    label: account.name || id,
    preset: account.preset,
    ready: hasAccountCredentials(account, ['api_key']),
  })),
);
const adding = ref(false);
const opened = ref('');
// A borrowed search is ready as added; a service with its own key opens for its key.
function add({ preset, lender }: SearchChoice) {
  const codingPlan = codingPlanAccountPresets(preset.id, preset.borrows_from);
  if (codingPlan && !accounts.value.some((a) => a.value === lender && a.ready && codingPlan.includes(a.preset ?? '')))
    return;
  const id = uniqueId(
    codingPlan ? preset.id : preset.id.replace(/_search$/, ''),
    (taken) => taken in search.value.providers,
  );
  search.value.providers[id] = lender
    ? { preset: preset.id, enabled: true, credential_id: lender, proxy_enabled: true }
    : { preset: preset.id, enabled: true, proxy_enabled: true, api_key: null, base_url: null };
  if ((!lender && preset.key !== 'none') || preset.base_url_required) opened.value = id;
  adding.value = false;
}
function remove(id: string) {
  delete search.value.providers[id];
}
// A desktop drags a provider by its header; a phone by the grip at the end of its row, so the
// rest of the row still scrolls the page and opens the provider.
let suppressClickUntil = 0;
function preventDragClick(event: MouseEvent) {
  if (Date.now() <= suppressClickUntil) {
    event.preventDefault();
    event.stopPropagation();
  }
}
const reduced = useReducedMotion();
const controls = new Map<string, ReturnType<typeof useDragControls>>();
watch(order, (ids) => {
  for (const id of controls.keys()) if (!ids.includes(id)) controls.delete(id);
});
const controlsOf = (id: string) => controls.get(id) ?? controls.set(id, useDragControls()).get(id)!;
</script>

<template>
  <section class="set-section">
    <header class="set-section-head set-field-heading">
      <h3>{{ tr('搜索提供商', 'Search providers') }}</h3>
      <SettingHint
        icon-only
        :label="tr('提供商说明', 'About providers')"
        :text="
          tr(
            'Web Search 按这里的顺序询问，前一个用不了（额度用尽、密钥失效、服务故障）时自动换下一个。各服务可以选择公共账户池中的账户。拖动可以调整顺序。',
            'Web Search asks these in order and moves on when one cannot answer - its quota spent, its key refused, its service down. Search that comes with a subscription uses the model provider account. Drag to reorder.',
          )
        "
      />
    </header>
    <div class="search-list">
      <ReorderGroup v-if="order.length" v-model:values="order" as="div" axis="y" class="search-order">
        <ReorderItem
          v-for="(id, index) in order"
          :key="id"
          :value="id"
          as="div"
          :layout="reduced ? snapReorderLayout : true"
          :drag-momentum="!reduced"
          :drag-transition="reduced ? snapReorderDrag : undefined"
          :drag-listener="!isMobile"
          :drag-controls="controlsOf(id)"
          @drag-start="suppressClickUntil = Infinity"
          @drag-end="suppressClickUntil = Date.now() + 250"
          @click.capture="preventDragClick"
        >
          <SearchProvider
            :id="id"
            :position="index + 1"
            :value="search.providers[id]!"
            :preset="presetOf(search.providers[id]!.preset)"
            :status="statuses[id]"
            :status-known="statusesKnown"
            :lenders="lendersFor(presetOf(search.providers[id]!.preset))"
            :initially-open="id === opened"
            :save="save"
            :dirty="dirty"
            :busy="busy"
            @remove="remove(id)"
            @checked="emit('checked')"
            @grab="controlsOf(id).start($event)"
            @move="move(id, $event)"
          />
        </ReorderItem>
      </ReorderGroup>
      <p v-if="!order.length" class="provider-list-empty">{{ tr('还没有搜索提供商。', 'No search providers yet.') }}</p>
      <button type="button" class="provider-add" :disabled="busy" @click="adding = true">
        <span class="provider-add-icon"><Icon name="plus" /></span
        ><span>{{ tr('添加搜索提供商', 'Add search provider') }}</span>
      </button>
    </div>
  </section>

  <AddSearchProvider
    v-if="adding"
    :presets="presets"
    :accounts="accounts"
    :taken="Object.values(search.providers)"
    @close="adding = false"
    @select="add"
  />
</template>

<style scoped>
.search-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 12px;
}
.search-order {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 12px;
}
@media (max-width: 899px) {
  .search-list,
  .search-order {
    gap: 10px;
  }
}
</style>
