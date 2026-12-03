<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import {
  providerCredentialIds,
  applyProviderCredentialIds,
  type CredentialBinding,
  type ExtensionPoolFeatures,
} from '../../core/provider-presets.ts';
import { hasAccountCredentials } from '../../domain/settings/accountCompatibility.ts';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import AccountPicker from './AccountPicker.vue';
import { accountPresetBrand, useAccountCatalog } from './useAccountCatalog.ts';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import SelectField from '../../domain/providers/SelectField.vue';
import { configDraftKey } from './useConfigDraft.ts';
const props = defineProps<{
  value: CredentialBinding & { preset?: string | null };
  allowed?: string[];
  preset?: string;
  family?: keyof ExtensionPoolFeatures;
  required?: boolean;
  explicitAccount?: boolean;
  requiredCredentials?: string[];
}>();
const { draft, catalog, extensionPools } = inject(configDraftKey)!;
const accountCatalog = useAccountCatalog();
const brand = (id: string) => accountPresetBrand(accountCatalog.value, draft.value.accounts[id]?.preset);
const ids = computed(() => providerCredentialIds(props.value));
const supported = computed(() =>
  props.family ? extensionPools?.value[props.family] === true : catalog.value.account_pools === true,
);
const credentials = computed(() => (props.explicitAccount ? ['api_key'] : props.requiredCredentials));
const pickerPreset = computed(() => (props.family ? props.preset : (props.value.preset ?? undefined)));
const options = computed(() => {
  const first = draft.value.accounts?.[ids.value[0] ?? ''];
  if (
    !supported.value ||
    !first ||
    (!props.family && props.value.preset && first.preset !== props.value.preset) ||
    (props.allowed && !props.allowed.includes(first.preset ?? ''))
  )
    return [];
  return Object.entries(draft.value.accounts)
    .filter(
      ([id, a]) =>
        !ids.value.includes(id) &&
        a.preset === first.preset &&
        (!credentials.value?.length || hasAccountCredentials(a, credentials.value)),
    )
    .map(([id, a]) => ({ value: id, label: a.name || id, brand: brand(id) }));
});
const adding = ref(false);
function save(next: string[]) {
  applyProviderCredentialIds(props.value, next);
  adding.value = false;
}
function move(index: number, by: number) {
  const next = ids.value.slice();
  next.splice(index + by, 0, ...next.splice(index, 1));
  save(next);
}
</script>
<template>
  <div
    class="pool-editor"
    :class="{
      extension: family,
      'required-picker': (required || explicitAccount) && ids.length === 1,
      bindable: ids.length > 1 || options.length,
    }"
  >
    <AccountPicker
      v-if="ids.length < 2"
      :model-value="ids[0] ?? (required ? '' : undefined)"
      :required="required || explicitAccount"
      :explicit-account="explicitAccount"
      :required-credentials="credentials"
      :preset="pickerPreset"
      :allowed="allowed"
      @update:model-value="save($event ? [$event] : [])"
    />
    <button
      v-if="ids.length === 1 && options.length"
      type="button"
      class="btn ghost icon-only pool-add"
      :aria-label="tr('添加备用账户', 'Add backup account')"
      :title="tr('添加备用账户', 'Add backup account')"
      :aria-expanded="adding"
      @click="adding = !adding"
    >
      <Icon name="plus" :size="16" />
    </button>
    <div
      v-if="ids.length > 1 || (adding && options.length)"
      class="pool-field"
      :class="{ 'control-surface pool-surface': ids.length > 1 }"
    >
      <ol v-if="ids.length > 1" class="pool-list">
        <li v-for="(id, i) in ids" :key="id" class="set-row">
          <span class="pool-identity" :title="draft.accounts[id]?.name || id">
            <ProviderIcon v-if="brand(id)" :brand="brand(id)" />
            <span class="pool-name">{{ draft.accounts[id]?.name || id }}</span>
          </span>
          <button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('上移', 'Move up')"
            :title="tr('上移', 'Move up')"
            v-if="supported"
            :disabled="i === 0"
            @click="move(i, -1)"
          >
            <Icon name="chevron-up" :size="16" />
          </button>
          <button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('下移', 'Move down')"
            :title="tr('下移', 'Move down')"
            v-if="supported"
            :disabled="i === ids.length - 1"
            @click="move(i, 1)"
          >
            <Icon name="chevron-down" :size="16" />
          </button>
          <button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('移除', 'Remove')"
            :title="tr('移除', 'Remove')"
            v-if="supported"
            @click="save(ids.filter((k) => k !== id))"
          >
            <Icon name="x" :size="15" />
          </button>
        </li>
      </ol>
      <template v-if="options.length"
        ><button v-if="!adding" type="button" class="btn ghost pool-add pool-footer" @click="adding = true">
          <Icon name="plus" :size="15" />{{ tr('添加备用账户', 'Add backup account') }}
        </button>
        <SelectField
          v-else
          class="pool-select"
          model-value=""
          :options="options"
          :aria-label="tr('备用账户', 'Backup account')"
          :placeholder="tr('选择备用账户', 'Select backup account')"
          @update:model-value="save([...ids, $event])"
      /></template>
    </div>
  </div>
</template>
<style scoped>
.pool-editor {
  min-width: 0;
}
.pool-editor.extension {
  container-type: inline-size;
  container-name: extension-accounts;
}
/* The first backup action only binds an existing account. In both modes the field
   occupies the same track; reserve the other two for unlink and add-backup. */
.bindable {
  --action: 36px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(2, var(--action));
  gap: 4px 6px;
  align-items: center;
}
.bindable :deep(.account-picker) {
  display: contents;
}
.pool-field {
  grid-column: 1;
  min-width: 0;
}
/* Required extension accounts have no unlink action. Reserve only the tracks
   actually used, so the final action always lines up with the field edge. */
.extension.required-picker.bindable {
  grid-template-columns: minmax(0, 1fr) var(--action);
}
.extension > .pool-add {
  grid-column: -2;
}
.extension :deep(.account-picker > .icon-only) {
  grid-column: -3;
}
.extension > .pool-field:not(.pool-surface) {
  grid-column: 1/-1;
}
@container extension-accounts (max-width: 450px) {
  .extension > .pool-surface {
    grid-column: 1/-1;
  }
}
/* Keep at least 140px for the selected name, beside 36px actions and 6px gaps. */
@container extension-accounts (width < 224px) {
  .extension.bindable:not(.required-picker) :deep(.account-picker .control-select) {
    grid-column: 1/-1;
  }
}
@container extension-accounts (width < 182px) {
  .extension.required-picker :deep(.account-picker .control-select) {
    grid-column: 1/-1;
  }
}
@container provider-auth (max-width: 450px) {
  .bindable {
    grid-template-columns: repeat(2, var(--action)) minmax(0, 1fr);
  }
  .bindable :deep(.account-picker .control-select),
  .pool-field {
    grid-column: 1/-1;
  }
}
.pool-surface {
  padding: 0;
  overflow: hidden;
}
.pool-list {
  list-style: none;
  padding: 0;
  margin: 0;
}
.pool-list > .set-row {
  --action-size: 30px;
  grid-template-columns: minmax(0, 1fr) repeat(3, var(--action-size));
  gap: 2px;
  min-height: 38px;
  padding: 0 6px 0 10px;
  background: transparent;
}
.pool-identity {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.pool-identity :deep(.provider-icon-fallback) {
  color: var(--fg-subtle);
}
.pool-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font: 500 13.5px/1.45 var(--font);
  color: var(--fg);
}
.pool-list .icon-only {
  width: var(--action-size);
  height: var(--action-size);
  color: var(--fg-subtle);
}
.pool-list .icon-only:disabled {
  opacity: 0.3;
  background: transparent;
}
.pool-footer,
.pool-surface > .pool-select {
  width: 100%;
  min-height: 38px;
  border: 0;
  border-radius: 0;
  padding-inline: 10px;
  background: transparent;
}
.pool-list > li + li,
.pool-surface > .pool-footer,
.pool-surface > .pool-select {
  border-top: 1px solid var(--line);
}
.pool-footer {
  gap: 6px;
  justify-content: flex-start;
  color: var(--fg-subtle);
}
.pool-surface > :is(.pool-footer, .pool-select):focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
@media (hover: hover) {
  .pool-list .icon-only:hover:not(:disabled) {
    border-color: var(--line);
    color: var(--fg);
  }
}
@media (max-width: 899px), (pointer: coarse) {
  @container extension-accounts (width < 240px) {
    .extension.bindable:not(.required-picker) :deep(.account-picker .control-select) {
      grid-column: 1/-1;
    }
  }
  @container extension-accounts (width < 190px) {
    .extension.required-picker :deep(.account-picker .control-select) {
      grid-column: 1/-1;
    }
  }
  .bindable {
    --action: 44px;
  }
  .pool-list > .set-row {
    --action-size: 44px;
  }
  .pool-add,
  .pool-field > .pool-select,
  .pool-editor :deep(.account-picker > .btn) {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
