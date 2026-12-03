<script setup lang="ts">
import { computed, inject, onMounted } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import SelectField from '../../domain/providers/SelectField.vue';
import { configDraftKey } from './useConfigDraft.ts';
import {
  compatibleAccounts,
  defaultAccount,
  hasAccountCredentials,
} from '../../domain/settings/accountCompatibility.ts';
import { accountPresetBrand, useAccountCatalog } from './useAccountCatalog.ts';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{
  modelValue?: string | null;
  preset?: string;
  allowed?: string[];
  required?: boolean;
  explicitAccount?: boolean;
  requiredCredentials?: string[];
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string | null] }>();
const { draft } = inject(configDraftKey)!;
const accountCatalog = useAccountCatalog();
const options = computed(() =>
  compatibleAccounts(draft.value.accounts ?? {}, props.allowed ?? (props.preset ? [props.preset] : undefined))
    .filter(([, account]) => !props.explicitAccount || hasAccountCredentials(account, props.requiredCredentials))
    .map(([id, a]) => ({
      value: id,
      label: a.name || id,
      brand: accountPresetBrand(accountCatalog.value, a.preset),
    })),
);
onMounted(() => {
  if (!props.explicitAccount && props.modelValue === '' && props.required && (props.allowed || props.preset)) {
    const id = defaultAccount(
      draft.value.accounts ?? {},
      props.allowed ?? (props.preset ? [props.preset] : undefined),
      props.requiredCredentials,
    );
    if (id) emit('update:modelValue', id);
  }
});
</script>
<template>
  <div class="account-picker">
    <SelectField
      :model-value="modelValue || ''"
      :placeholder="
        options.length
          ? tr('选择账户', 'Select account')
          : tr('请先在“账户”页添加账户', 'Add an account in Accounts first')
      "
      :options="options"
      :aria-label="tr('账户', 'Account')"
      @update:model-value="emit('update:modelValue', $event)"
    />
    <Hint v-if="modelValue && !required" :text="tr('解除关联', 'Unlink account')"
      ><button
        class="btn ghost icon-only"
        :aria-label="tr('解除关联', 'Unlink account')"
        @click="emit('update:modelValue', null)"
      >
        <Icon name="x" /></button
    ></Hint>
  </div>
</template>
<style scoped>
.account-picker {
  min-width: 0;
  max-width: 100%;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.account-picker :deep(.control-select) {
  flex: 1 1 140px;
  min-width: 0;
  max-width: 100%;
}
.btn {
  flex: none;
}
</style>
