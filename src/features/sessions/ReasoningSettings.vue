<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, toRef, watch } from 'vue';
import { i18n } from '../../core/i18n/index.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import {
  FALLBACK_EFFORT_LEVELS,
  STANDARD_EFFORTS,
  readModels,
  readProviders,
  type ModelInfo,
} from '../../core/provider-catalog.ts';
import { useSessionSelection, type ModelSelection } from './useSessionSelection.ts';
import { effortLabel, resolvedEffort } from './reasoningLabels.ts';
import CommandPanel from '../../ui/components/CommandPanel.vue';
import PickerList from '../../domain/providers/PickerList.vue';
import type { PickerItem } from '../../domain/providers/types.ts';
import SelectionStatus from './SelectionStatus.vue';

const panel = ref<InstanceType<typeof CommandPanel>>();
const props = defineProps<{ sessionId?: string; selection?: ModelSelection }>();
const emit = defineEmits<{ close: []; select: [value: ModelSelection] }>();
const { snapshot, loading, saving, error, conflict, reload, save } = useSessionSelection(
  toRef(props, 'sessionId'),
  toRef(props, 'selection'),
  (value) => emit('select', value),
);
const metadata = shallowRef<Omit<ModelInfo, 'id'>>();
const metadataError = shallowRef<unknown>();
const metadataBusy = ref(false);
const selected = ref('default'),
  query = ref(''),
  closing = ref(false);
const key = (effort?: string) => (effort ? `effort:${effort}` : 'default');
let controller = new AbortController();
const providerEfforts = shallowRef<Record<string, string | number>>({});
const standardLevels = STANDARD_EFFORTS;
const levelList = computed(() => {
  const levels = Object.keys(metadata.value?.reasoning_efforts ?? providerEfforts.value).filter(
    (level) => level !== 'none' && level !== 'auto',
  );
  const defaultLevel = metadata.value?.default_reasoning_effort;
  if (defaultLevel && !levels.includes(defaultLevel)) levels.push(defaultLevel);
  // Offer fallback choices only when the model and provider omit reasoning levels.
  const standard = !levels.length && metadata.value?.supports_reasoning !== false;
  if (standard) levels.push(...FALLBACK_EFFORT_LEVELS);
  const order = ['off', ...standardLevels];
  levels.sort(
    (a, b) =>
      (order.includes(a) ? order.indexOf(a) : order.length) - (order.includes(b) ? order.indexOf(b) : order.length),
  );
  return { levels, standard };
});
const levels = computed(() => levelList.value.levels);
const usingStandardLevels = computed(() => levelList.value.standard && !metadataBusy.value);
function resetChoice() {
  selected.value = key(resolvedEffort(snapshot.value?.reasoning_effort, metadata.value, providerEfforts.value));
}
async function loadMetadata() {
  controller.abort();
  controller = new AbortController();
  const signal = controller.signal;
  metadata.value = undefined;
  providerEfforts.value = {};
  metadataError.value = undefined;
  metadataBusy.value = false;
  if (!snapshot.value) return;
  const { provider, model } = snapshot.value;
  metadataBusy.value = true;
  try {
    const providers = await readProviders(signal);
    const selected = providers.find((item) => item.id === provider);
    if (!selected) throw new Error(i18n.t('model.providerUnavailable'));
    if (!signal.aborted) {
      metadata.value = selected.models[model];
      providerEfforts.value = selected.reasoning_efforts;
      resetChoice();
    }
    const info = (await readModels(selected, signal)).find((item) => item.id === model);
    if (!signal.aborted) {
      metadata.value = info;
      resetChoice();
    }
  } catch (cause) {
    if (!signal.aborted) metadataError.value = cause;
  } finally {
    if (!signal.aborted) metadataBusy.value = false;
  }
}
watch(() => snapshot.value?.reasoning_effort, resetChoice);
watch(
  [() => snapshot.value?.provider, () => snapshot.value?.model],
  () => {
    resetChoice();
    void loadMetadata();
  },
  { immediate: true },
);
onScopeDispose(() => controller.abort());
const unsupported = computed(() => metadata.value?.supports_reasoning === false);
interface EffortItem extends PickerItem {
  effort: string;
}
const choices = computed<EffortItem[]>(() => {
  const required = metadata.value?.reasoning_required;
  const constrained = required != null;
  const items: EffortItem[] = [
    {
      key: key('none'),
      effort: 'none',
      title: 'none',
      description: i18n.t('reasoning.none'),
      search: 'none',
      disabled: required,
    },
    ...levels.value.map((effort) => ({
      key: key(effort),
      effort,
      title: effortLabel(effort),
      search: effort,
      disabled: unsupported.value,
    })),
  ];
  const current = snapshot.value?.reasoning_effort;
  if (current && !constrained && !items.some((item) => item.effort === current))
    items.push({
      key: key(current),
      effort: current,
      title: current,
      description: i18n.t('picker.current'),
      disabled: unsupported.value,
    });
  const custom = query.value.trim();
  if (
    custom &&
    custom.toLowerCase() !== 'auto' &&
    !unsupported.value &&
    !constrained &&
    !items.some((item) => item.effort.toLocaleLowerCase() === custom.toLocaleLowerCase())
  ) {
    items.push({
      key: key(custom),
      effort: custom,
      title: i18n.t('reasoning.useCustom', { value: custom }),
      description: i18n.t('reasoning.customHint'),
      search: custom,
    });
  }
  return items;
});
async function apply(value: string) {
  if (loading.value || saving.value || closing.value || metadataBusy.value || !snapshot.value) return;
  const current = key(snapshot.value.reasoning_effort);
  if (value === current) {
    closing.value = true;
    panel.value?.close();
    return;
  }
  const choice = choices.value.find((item) => item.key === value);
  if (!choice || choice.disabled) return;
  const body = { reasoning_effort: choice.effort };
  if (await save(body)) {
    closing.value = true;
    panel.value?.close();
  } else selected.value = current;
}
</script>

<template>
  <CommandPanel ref="panel" :title="i18n.t('reasoning.title')" @close="emit('close')">
    <PickerList
      v-model="selected"
      v-model:query="query"
      :items="choices"
      :icons="false"
      :placeholder="i18n.t('reasoning.search')"
      :disabled="loading || (saving && !closing) || metadataBusy"
      @select="apply"
    >
      <template #status>
        <SelectionStatus
          :running="snapshot?.running"
          :error="error"
          :conflict="conflict"
          :loading="loading"
          :saving="saving && !closing"
          :busy="loading || (saving && !closing) || metadataBusy"
          :loading-text="i18n.t('reasoning.loading')"
          @retry="reload"
        />
      </template>
      <template #after>
        <div v-if="metadataError" class="load-error" role="alert">
          {{ describeError(metadataError).message
          }}<button class="btn ghost sm" @click="loadMetadata">{{ i18n.t('common.retry') }}</button>
        </div>
        <p v-if="unsupported" class="hint">{{ i18n.t('reasoning.unsupported') }}</p>
        <p v-else-if="usingStandardLevels" class="hint">{{ i18n.t('reasoning.standardHint') }}</p>
      </template>
    </PickerList>
  </CommandPanel>
</template>
