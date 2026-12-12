<script setup lang="ts">
import { computed, inject, ref } from 'vue';
import Modal from '../../ui/components/Modal.vue';
import { accountRemovalPlan, removeAccountAndServices } from './accountRemoval.ts';
import AccountEditor from './AccountEditor.vue';
import PickerDialog from '../../domain/providers/PickerDialog.vue';
import { useAccountCatalog, type AccountPreset } from './useAccountCatalog.ts';
import OrderedSettingsList from './OrderedSettingsList.vue';
import SettingHint from '../../domain/settings/SettingHint.vue';
import { serviceOrder } from './serviceOrder.ts';
import SettingsItemCard from './SettingsItemCard.vue';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import Icon from '../../ui/components/Icon.vue';
import { configDraftKey } from './useConfigDraft.ts';
import { presetBrand } from '../../domain/providers/providerPresentation.ts';
import { uniqueId } from '../../core/util/uniqueId.ts';
import { tr } from '../../core/i18n/tr.ts';
const { draft, busy } = inject(configDraftKey)!;
const accountCatalog = useAccountCatalog();
const canOrder = computed(() => Array.isArray(draft.value.account_order));
const order = computed<string[]>({
  get: () => serviceOrder(draft.value.account_order ?? [], draft.value.accounts ?? {}),
  set: (ids) => {
    if (canOrder.value && !busy?.value) draft.value.account_order = ids;
  },
});
function accountBrand(id: string) {
  const preset = draft.value.accounts[id]?.preset;
  return accountCatalog.value.find((p) => p.id === preset)?.brand || presetBrand(preset || '');
}
const accountChoices = computed(() =>
  accountCatalog.value.map((p) => ({
    key: p.id,
    title: p.name,
    brand: p.brand,
    description: p.description,
    search: p.id,
  })),
);
const created = ref('');
const editing = ref(''),
  adding = ref(false);
function add(preset?: AccountPreset) {
  draft.value.accounts ??= {};
  const id = uniqueId(preset?.id || 'account', (id) => id in draft.value.accounts);
  if (canOrder.value) draft.value.account_order = [...order.value, id];
  draft.value.accounts[id] = {
    name: preset ? preset.name : tr('新账户', 'New account'),
    preset: preset?.id || 'custom',
    credentials: {},
    credentials_env: {},
    proxy_enabled: true,
  };
  adding.value = false;
  editing.value = id;
  created.value = id;
}
const removing = ref(''),
  removalStep = ref(1);
const removalPlan = computed(() => accountRemovalPlan(draft.value, removing.value));
const serviceTags = computed(() =>
  Object.fromEntries(
    Object.keys(draft.value.accounts ?? {}).map((id) => {
      const { pools, extPools, models, searches, readers, images, mcp } = accountRemovalPlan(draft.value, id);
      const groups = new Set(extPools.map((item) => item.group));
      return [
        id,
        [
          (models.length || pools.length) && tr('模型', 'Models'),
          (searches.length || groups.has('search')) && tr('搜索', 'Search'),
          (readers.length || groups.has('fetch')) && tr('网页读取', 'Web fetch'),
          (images.length || groups.has('image_generation')) && tr('图片生成', 'Images'),
          mcp.length && 'MCP',
        ].filter((tag): tag is string => typeof tag === 'string'),
      ];
    }),
  ),
);
const keptPools = computed(() => [
  ...removalPlan.value.pools.map((id) => draft.value.providers[id]?.display_name || id),
  ...removalPlan.value.extPools.map((p) => p.id),
]);
const affected = computed(() => [
  ...removalPlan.value.mcp.map((id) => `MCP · ${id}`),
  ...removalPlan.value.models.map((id) => `${tr('模型', 'Model')} · ${draft.value.providers[id].display_name || id}`),
  ...removalPlan.value.searches.map((id) => `${tr('搜索', 'Search')} · ${id}`),
  ...removalPlan.value.images.map((id) => `${tr('图片生成', 'Image generation')} · ${id}`),
  ...removalPlan.value.readers.map((id) => `${tr('网页读取', 'Web fetch')} · ${id}`),
]);
function remove(id: string) {
  removing.value = id;
  removalStep.value = 1;
}
function confirmRemoval() {
  if (busy?.value) return;
  if (removalStep.value === 1 && affected.value.length) {
    removalStep.value = 2;
    return;
  }
  removeAccountAndServices(draft.value, removing.value);
  if (editing.value === removing.value) editing.value = '';
  removing.value = '';
}
</script>
<template>
  <section class="set-section" data-setting="accounts">
    <header class="set-section-head set-field-heading">
      <h3>{{ tr('登录与凭据', 'Sign-in and credentials') }}</h3>
      <SettingHint
        v-if="canOrder"
        icon-only
        :label="tr('账户顺序', 'Account order')"
        :text="
          tr(
            '拖动调整账户状态和侧栏额度的显示顺序。侧栏优先显示首个有额度或余额的账户，不改变服务调用顺序。',
            'Drag to reorder account status and the sidebar. The first account with quota or balance is shown. This does not change routing.',
          )
        "
      />
    </header>
    <div class="settings-resource-list account-list">
      <p v-if="!Object.keys(draft.accounts ?? {}).length" class="provider-list-empty">
        {{ tr('还没有添加账户。', 'No accounts yet.') }}
      </p>
      <OrderedSettingsList
        v-if="order.length"
        v-model="order"
        @open="editing = $event"
        v-slot="{ id, index, open, grab, move }"
      >
        <SettingsItemCard
          :draggable="canOrder && order.length > 1"
          :position="canOrder && order.length > 1 ? Number(index) + 1 : undefined"
          :title="draft.accounts[id]?.name || id"
          :edit-hint="tr('编辑账户', 'Edit account')"
          :remove-hint="tr('删除账户', 'Delete account')"
          @open="open"
          @grab="grab"
          @move="move"
          @remove="remove(id)"
        >
          <template v-if="serviceTags[id]?.length" #trailing>
            <span class="account-service-tags"
              ><span v-for="tag in serviceTags[id]" :key="tag">{{ tag }}</span></span
            >
          </template>
          <template #mark><ProviderIcon :brand="accountBrand(id)" fallback="key" /></template>
        </SettingsItemCard>
      </OrderedSettingsList>
      <button type="button" class="provider-add" @click="adding = true">
        <span class="provider-add-icon"><Icon name="plus" /></span><span>{{ tr('添加账户', 'Add account') }}</span>
      </button>
    </div>
    <PickerDialog
      v-if="adding"
      :items="accountChoices"
      :title="tr('添加账户', 'Add account')"
      :placeholder="tr('搜索账户平台…', 'Search account platforms…')"
      @close="adding = false"
      @choose="add(accountCatalog.find((p) => p.id === $event))"
    >
      <template #footer-start
        ><button class="btn ghost" @click="add()">{{ tr('自定义账户', 'Custom account') }}</button></template
      >
    </PickerDialog>
    <AccountEditor
      v-if="editing"
      :id="editing"
      :suggest-services="editing === created"
      :allow-remove="true"
      @remove="remove(editing)"
      @close="
        editing = '';
        created = '';
      "
    />
    <Modal
      compact
      :open="!!removing"
      :layer="110"
      :title="
        removalStep === 1
          ? tr('删除账户？', 'Delete account?')
          : tr('同时删除关联服务？', 'Delete linked services too?')
      "
      @close="removing = ''"
    >
      <p v-if="removalStep === 1">
        {{ tr('是否删除账户', 'Delete account') }}「{{ draft.accounts?.[removing]?.name || removing }}」？
      </p>
      <template v-else>
        <p>
          {{
            tr('删除此账户会同时删除以下服务配置：', 'Deleting this account also removes these service configurations:')
          }}
        </p>
        <ul class="account-removal-list">
          <li v-for="item in affected" :key="item">{{ item }}</li>
        </ul>
        <p v-if="removalPlan.resetsDefault">
          {{
            tr(
              '当前默认模型属于该账户，将一并清空，需要重新选择。',
              'The default model belongs to this account and will be cleared. Choose another default model afterward.',
            )
          }}
        </p>
      </template>
      <p v-if="keptPools.length">
        {{
          tr(
            '只从以下服务的账户池移出，服务和默认模型会保留：',
            'Removed from these pools only; services and default model are kept:',
          )
        }}
        {{ keptPools.join('、') }}
      </p>
      <template #footer
        ><button class="btn ghost" @click="removing = ''">{{ tr('取消', 'Cancel') }}</button
        ><button class="btn danger" :disabled="busy" @click="confirmRemoval">
          {{ removalStep === 1 && affected.length ? tr('继续', 'Continue') : tr('确认删除', 'Confirm deletion') }}
        </button></template
      >
    </Modal>
  </section>
</template>
<style scoped>
.account-service-tags {
  display: flex;
  flex: 0 1 auto;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  max-width: 48%;
}
.account-service-tags > span {
  border: 1px solid var(--line);
  border-radius: 5px;
  padding: 2px 6px;
  color: var(--fg-muted);
  font-size: 11px;
  line-height: 1.4;
  white-space: nowrap;
}
.account-removal-list {
  max-height: 240px;
  overflow-y: auto;
  padding-left: 22px;
  overflow-wrap: anywhere;
}
@media (max-width: 899px) {
  .account-service-tags {
    max-width: none;
    justify-content: flex-start;
    margin-top: 4px;
  }
}
</style>
