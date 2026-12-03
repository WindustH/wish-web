<script setup lang="ts">
// Picks a search service to add: the searches that come with a configured subscription first,
// then the services that take a key of their own. The same picker as adding a model provider.
import { providerCredentialIds, type CredentialBinding } from '../../core/provider-presets.ts';
import { computed } from 'vue';
import ProviderPickerDialog from '../../domain/providers/ProviderPickerDialog.vue';
import type { SearchPreset } from '../../core/api/endpoints.ts';
import { presetBrand, providerName } from '../../domain/providers/providerPresentation.ts';
import { codingPlanAccountPresets, codingPlanForService } from '../../domain/settings/accountCompatibility.ts';
import { codingPlanAccountHint, webServiceIdentity } from '../../domain/settings/webServicePresentation.ts';
import { tr } from '../../core/i18n/tr.ts';

export type SearchChoice = { preset: SearchPreset; lender?: string };

const props = defineProps<{
  presets: SearchPreset[];
  accounts: { value: string; label: string; preset?: string | null; ready: boolean }[];
  // What is configured already: a borrowed search once per account.
  taken: (CredentialBinding & { preset: string })[];
}>();
const emit = defineEmits<{ close: []; select: [choice: SearchChoice] }>();

const choices = computed(() => {
  const list: (SearchChoice & { key: string; description?: string; annotation?: string; disabled?: boolean })[] = [];
  for (const preset of props.presets.filter(
    (preset) => preset.borrows_from?.length || codingPlanForService(preset.id),
  )) {
    const codingPlan = codingPlanAccountPresets(preset.id, preset.borrows_from);
    const allowed = codingPlan ?? preset.borrows_from ?? [];
    const lenders = props.accounts.filter(
      (model) => allowed.includes(model.preset ?? '') && (!codingPlan || model.ready),
    );
    const free = lenders.filter(
      (model) =>
        !props.taken.some((item) => item.preset === preset.id && providerCredentialIds(item).includes(model.value)),
    );
    for (const model of free) {
      list.push({
        key: `${preset.id}:${model.value}`,
        preset,
        lender: model.value,
        annotation: codingPlan ? model.label : undefined,
        description: codingPlan
          ? undefined
          : tr(`订阅附带 · 借用 ${model.label}，无需密钥`, `With your subscription · uses ${model.label}, no key`),
      });
    }
    if (!lenders.length) {
      const needed = [...new Set(allowed.map((id) => providerName(presetBrand(id) ?? id)))].join(tr('或', ' or '));
      list.push({
        key: preset.id,
        preset,
        disabled: !!codingPlan,
        annotation: codingPlan ? codingPlanAccountHint() : undefined,
        description: codingPlan ? undefined : tr(`关联或新建 ${needed} 账户`, `Link or create a ${needed} account`),
      });
    }
  }
  for (const preset of props.presets.filter(
    (preset) => !preset.borrows_from?.length && !codingPlanForService(preset.id),
  )) {
    const access =
      preset.key === 'none'
        ? preset.base_url_required
          ? tr('自建 · 无需密钥', 'Self-hosted · no key')
          : tr('免费限速 · 无需密钥', 'Free, rate-limited · no key')
        : tr('需要密钥', 'Needs a key');
    list.push({ key: preset.id, preset, description: access });
  }
  return list;
});
const items = computed(() =>
  choices.value.map((choice) => {
    const { preset } = choice;
    const identity = webServiceIdentity(preset.id, preset);
    return {
      ...identity,
      key: choice.key,
      description: identity.description || choice.description,
      annotation: choice.annotation ?? (identity.description ? choice.description : undefined),
      search: `${identity.search} ${preset.name} ${choice.lender ?? ''}`,
      icon: 'web-search',
      disabled: choice.disabled,
    };
  }),
);
function choose(key: string) {
  const choice = choices.value.find((item) => item.key === key);
  if (choice && !choice.disabled) emit('select', { preset: choice.preset, lender: choice.lender });
}
</script>

<template>
  <ProviderPickerDialog :items="items" @close="emit('close')" @choose="choose" />
</template>
