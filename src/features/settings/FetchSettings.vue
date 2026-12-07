<script setup lang="ts">
import SettingHint from '../../domain/settings/SettingHint.vue';
import { watch } from 'vue';
import { serviceOrder } from './serviceOrder.ts';
import { computed, inject, ref } from 'vue';
import OrderedSettingsList from './OrderedSettingsList.vue';
import { post } from '../../core/api/client.ts';
import WebProviderEditor from './WebProviderEditor.vue';
import ProviderPickerDialog from '../../domain/providers/ProviderPickerDialog.vue';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import Icon from '../../ui/components/Icon.vue';
import SettingsItemCard from './SettingsItemCard.vue';
import { useExtensionSummary } from './useExtensionSummary.ts';
import { configDraftKey } from './useConfigDraft.ts';
import { providerCredentialIds } from '../../core/provider-presets.ts';
import type { PickerItem } from '../../domain/providers/types.ts';
import {
  codingPlanAccountHint,
  webServiceIdentity,
  webServiceSubtitle,
} from '../../domain/settings/webServicePresentation.ts';
import {
  codingPlanForService,
  compatibleAccounts,
  fetchAccountPresets,
  hasAccountCredentials,
} from '../../domain/settings/accountCompatibility.ts';
import { uniqueId } from '../../core/util/uniqueId.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeCodingPlanCheckError } from '../../core/i18n/errorMessages.ts';
import { showError } from '../../ui/errorDialog.ts';
import { toast } from '../../ui/toast.ts';
const props = defineProps<{ save: () => Promise<boolean> }>();
const { draft, fetchCatalog: catalog } = inject(configDraftKey)!;
const config = computed(() => (draft.value.fetch ??= { order: [], providers: {} }));
const order = computed<string[]>({
  get: () => serviceOrder(config.value.order, config.value.providers),
  set: (ids) => {
    config.value.order = ids;
  },
});
const editing = ref(''),
  adding = ref(false),
  checking = ref('');
const current = computed(() => config.value.providers[editing.value]);
const spec = (id: string) => catalog.value.find((p) => p.id === id);
const codingPlan = computed(() => current.value && codingPlanForService(current.value.preset));
const identity = (id: string) => webServiceIdentity(id, spec(id));
const allowedAccounts = (id: string) => fetchAccountPresets(id, spec(id)?.account_preset);
const choices = computed<(PickerItem & { preset: string; account?: string })[]>(() =>
  catalog.value.flatMap((p) => {
    const item = { ...identity(p.id), key: p.id, preset: p.id, icon: 'web-reader' };
    if (codingPlanForService(p.id)) {
      const accounts = compatibleAccounts(draft.value.accounts ?? {}, allowedAccounts(p.id)).filter(([, account]) =>
        hasAccountCredentials(account, ['api_key']),
      );
      if (!accounts.length) return [{ ...item, disabled: true, annotation: codingPlanAccountHint() }];
      return accounts.flatMap(([id, account]) => {
        if (
          Object.values(config.value.providers).some(
            (service) => service.preset === p.id && providerCredentialIds(service).includes(id),
          )
        )
          return [];
        return [{ ...item, key: `${p.id}:${id}`, account: id, annotation: account.name || id }];
      });
    }
    const access =
      p.id === 'codex_fetch'
        ? tr('使用 ChatGPT 账户读取网页', 'Read webpages with a ChatGPT account')
        : p.key === 'none'
          ? tr('无需密钥', 'No key')
          : p.key === 'optional'
            ? tr('无需密钥，也可关联账户', 'Works without a key; an account is optional')
            : tr('关联已有账户，或添加新的 API Key', 'Link an existing account or add an API key');
    return [{ ...item, description: item.description || access, annotation: item.description ? access : undefined }];
  }),
);
const creating = ref('');
watch(editing, (id) => {
  if (id !== creating.value) creating.value = '';
});
function add(key: string) {
  const choice = choices.value.find((item) => item.key === key);
  if (!choice || choice.disabled) return;
  const { preset, account } = choice;
  const id = uniqueId(preset, (id) => id in config.value.providers);
  config.value.providers[id] = { preset, enabled: true, credential_id: account ?? null, proxy_enabled: true };
  config.value.order.push(id);
  adding.value = false;
  if (!account) creating.value = editing.value = id;
}
function remove(id: string) {
  delete config.value.providers[id];
  config.value.order = config.value.order.filter((v: string) => v !== id);
  if (editing.value === id) editing.value = '';
}
async function check(id: string) {
  if (checking.value) return;
  const isCodingPlan = codingPlanForService(config.value.providers[id].preset);
  checking.value = id;
  try {
    if (!(await props.save())) return;
    await post(`/fetch/providers/${encodeURIComponent(id)}/check`, {});
    toast(tr('网页读取成功', 'Page fetched successfully'));
  } catch (error) {
    const title = tr('网页读取失败', 'Fetch failed');
    if (isCodingPlan)
      showError({
        title,
        message: describeCodingPlanCheckError(
          error,
          tr('网页读取服务未能通过检查。', 'The page-reading service could not complete the check.'),
        ),
      });
    else showError({ title, error });
  } finally {
    checking.value = '';
  }
}
const summary = useExtensionSummary('fetch', () => 'fetch/providers');
const accountSummary = (id: string) => {
  const service = config.value.providers[id];
  return summary(
    id,
    service,
    spec(service.preset)?.key === 'none' ? tr('无需密钥', 'No key') : tr('未关联账户', 'No linked account'),
  );
};
const subtitle = (id: string) => identity(config.value.providers[id].preset).description;
</script>
<template>
  <section class="set-section">
    <header class="set-section-head set-field-heading">
      <h3>{{ tr('网页读取提供商', 'Webpage readers') }}</h3>
      <SettingHint
        icon-only
        :label="tr('提供商说明', 'About providers')"
        :text="
          tr(
            '按顺序尝试读取服务，可以复用已有账户。拖动可以调整顺序。',
            'Readers are tried in order and can share existing accounts. Drag to reorder.',
          )
        "
      />
    </header>
    <div class="fetch-list">
      <OrderedSettingsList
        v-if="order.length"
        v-model="order"
        @open="editing = $event"
        v-slot="{ id, index, open, grab, move }"
      >
        <SettingsItemCard
          draggable
          :title="identity(config.providers[id].preset).title"
          :summary="subtitle(id) || accountSummary(id)"
          :secondary="subtitle(id) ? accountSummary(id) : undefined"
          :label="
            webServiceSubtitle(
              identity(config.providers[id].preset).title,
              subtitle(id),
              subtitle(id) ? accountSummary(id) : undefined,
            )
          "
          :position="Number(index) + 1"
          :state="{
            kind: config.providers[id].enabled ? 'ok' : 'disabled',
            text: config.providers[id].enabled ? tr('已启用', 'Enabled') : tr('已停用', 'Disabled'),
          }"
          :edit-hint="tr('编辑', 'Edit')"
          :remove-hint="tr('删除', 'Delete')"
          :check-hint="tr('测试', 'Test')"
          :checking="checking === id"
          :busy="!!checking"
          @open="open"
          @remove="remove(id)"
          @check="check(id)"
          @grab="grab"
          @move="move"
        >
          <template #mark
            ><ProviderIcon :brand="identity(config.providers[id].preset).brand" fallback="globe"
          /></template>
        </SettingsItemCard>
      </OrderedSettingsList>
      <p v-if="!order.length" class="provider-list-empty">
        {{ tr('还没有网页读取提供商。', 'No webpage readers yet.') }}
      </p>
      <button type="button" class="provider-add" @click="adding = true">
        <span class="provider-add-icon"><Icon name="plus" /></span><span>{{ tr('添加提供商', 'Add provider') }}</span>
      </button>
    </div>
    <ProviderPickerDialog v-if="adding" :items="choices" @close="adding = false" @choose="add" />
    <WebProviderEditor
      v-if="current"
      family="fetch"
      :value="current"
      :title="identity(current.preset).title"
      :description="identity(current.preset).description"
      :open="true"
      :creating="!!creating && creating === editing"
      :account="spec(current.preset)?.key !== 'none'"
      :allowed="allowedAccounts(current.preset)"
      :explicit-account="!!codingPlan"
      :fixed-endpoint="!!codingPlan || spec(current.preset)?.fixed_endpoint"
      :address-placeholder="spec(current.preset)?.base_url"
      :docs="spec(current.preset)?.docs_url"
      :checking="checking === editing"
      :busy="!!checking"
      @close="editing = ''"
      @check="check(editing)"
      @remove="remove(editing)"
    />
  </section>
</template>
<style scoped>
.fetch-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  gap: 12px;
}
@media (max-width: 899px) {
  .fetch-list {
    gap: 10px;
  }
}
</style>
