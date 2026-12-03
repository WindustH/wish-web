<script setup lang="ts">
// One search provider: a card with whether it can search now, and its editor.
import { computed, ref } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import WebProviderEditor from './WebProviderEditor.vue';
import { useExtensionSummary } from './useExtensionSummary.ts';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { searchCheck, type SearchPreset, type SearchProviderStatus } from '../../core/api/endpoints.ts';
import { showError } from '../../ui/errorDialog.ts';
import { toast } from '../../ui/toast.ts';
import { describeCodingPlanCheckError, describeEmbeddedError } from '../../core/i18n/errorMessages.ts';
import { codingPlanAccountPresets } from '../../domain/settings/accountCompatibility.ts';
import { webServiceIdentity, webServiceSubtitle } from '../../domain/settings/webServicePresentation.ts';
import { tr } from '../../core/i18n/tr.ts';

import SettingsItemCard, { type ItemState } from './SettingsItemCard.vue';

import type { WebProviderConfig } from '../../core/configTypes.ts';
export type SearchProviderConfig = WebProviderConfig;
const props = defineProps<{
  id: string;
  position: number;
  value: SearchProviderConfig;
  preset?: SearchPreset;
  status?: SearchProviderStatus;
  statusKnown?: boolean;
  // Model providers this one can borrow: the ones whose preset the search comes with.
  lenders: { value: string; label: string; brand?: string }[];
  initiallyOpen?: boolean;
  save?: () => Promise<boolean>;
  dirty?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{ remove: []; checked: []; grab: [event: PointerEvent]; move: [delta: number] }>();
const isMobile = useIsMobile();

const editing = ref(props.initiallyOpen ?? false);
const creating = ref(editing.value);
const checking = ref(false);

const identity = computed(() => webServiceIdentity(props.value.preset, props.preset));
const codingPlan = computed(() => codingPlanAccountPresets(props.value.preset, props.preset?.borrows_from));
const allowed = computed(
  () => codingPlan.value ?? (props.preset?.borrows_from?.length ? props.preset.borrows_from : undefined),
);
const borrowed = computed(() => !!props.preset?.borrows_from?.length);
const lenderName = computed(
  () =>
    props.lenders.find((item) => item.value === props.value.auth_provider)?.label ?? props.value.auth_provider ?? '',
);
const address = computed(() => props.value.base_url || props.status?.base_url || '');
const summary = useExtensionSummary('search');
const subtitle = computed(() =>
  summary(
    props.id,
    props.value,
    codingPlan.value
      ? tr('未关联账户', 'No linked account')
      : borrowed.value
        ? tr(`借用 ${lenderName.value} 的账户`, `Uses ${lenderName.value}'s account`)
        : [props.preset?.key === 'none' ? tr('无需密钥', 'No key') : tr('自带密钥', 'Own key'), address.value]
            .filter(Boolean)
            .join(' · '),
    undefined,
    props.status,
  ),
);
const problem = computed(() => {
  const status = props.status;
  if (codingPlan.value && (status?.problem || status?.problem_code))
    return describeCodingPlanCheckError(
      { code: status.problem_code, details: status.problem_details },
      tr('此搜索提供商暂不可用。', 'This search provider is unavailable.'),
    );
  return status?.problem || status?.problem_code
    ? describeEmbeddedError(
        status.problem_code,
        status.problem,
        status.problem_details,
        tr('此搜索提供商暂不可用。', 'This search provider is unavailable.'),
      )
    : '';
});
// The badge describes configuration, just like models and readers. Test failures stay separate.
const state = computed<ItemState>(() =>
  props.value.enabled
    ? { kind: 'ok', text: tr('已启用', 'Enabled') }
    : { kind: 'disabled', text: tr('已停用', 'Disabled') },
);

// A search goes to what is saved, so unsaved edits are saved first.
async function check() {
  if (checking.value) return;
  checking.value = true;
  try {
    if (props.dirty && props.save && !(await props.save())) return;
    const result = await searchCheck(props.id);
    const seconds = (result.duration_ms / 1000).toFixed(1);
    toast(
      tr(
        `${webServiceSubtitle(identity.value.title, identity.value.description)} 可以搜索：${result.results.length} 条结果，${seconds} 秒`,
        `${webServiceSubtitle(identity.value.title, identity.value.description)} works: ${result.results.length} result${result.results.length === 1 ? '' : 's'} in ${seconds} s`,
      ),
    );
  } catch (error) {
    const title = tr('搜索失败', 'The search failed');
    if (codingPlan.value)
      showError({
        title,
        message: describeCodingPlanCheckError(
          error,
          tr('搜索服务未能通过检查。', 'The search service could not complete the check.'),
        ),
      });
    else showError({ title, error });
  } finally {
    checking.value = false;
    emit('checked');
  }
}
</script>

<template>
  <SettingsItemCard
    :title="identity.title"
    :summary="identity.description || subtitle"
    :secondary="identity.description ? subtitle : undefined"
    :label="webServiceSubtitle(identity.title, identity.description, identity.description ? subtitle : undefined)"
    :state="state"
    :position="position"
    draggable
    :edit-hint="tr('编辑', 'Edit')"
    :remove-hint="tr('删除', 'Delete')"
    :check-hint="tr('测试', 'Test')"
    :checking="checking"
    :busy="busy"
    @open="
      creating = false;
      editing = true;
    "
    @remove="emit('remove')"
    @check="check"
    @grab="emit('grab', $event)"
    @move="emit('move', $event)"
  >
    <template #mark><ProviderIcon :brand="identity.brand" fallback="globe" /></template>
    <div v-if="!isMobile && problem && value.enabled" class="search-problem">
      <Icon name="triangle-alert" />
      <p>{{ problem }}</p>
    </div>

    <WebProviderEditor
      family="search"
      :title="identity.title"
      :description="identity.description"
      :value="value"
      :open="editing"
      :creating="creating"
      :account="preset?.key !== 'none'"
      :allowed="allowed"
      :explicit-account="!!codingPlan"
      :fixed-endpoint="!!codingPlan || preset?.fixed_endpoint"
      :address-placeholder="preset?.base_url_placeholder || (preset?.base_url_required ? 'https://' : undefined)"
      :address-hint="preset?.base_url_required ? tr('你部署的实例的地址', 'Where your instance is') : undefined"
      :docs="preset?.docs_url"
      :problem="problem"
      :busy="busy"
      :checking="checking"
      @close="editing = false"
      @check="check"
      @remove="
        editing = false;
        emit('remove');
      "
    />
  </SettingsItemCard>
</template>

<style scoped>
.search-problem {
  display: flex;
  gap: 10px;
  padding: 10px 16px 12px;
  border-top: 1px solid var(--line);
  color: var(--err);
  font-size: 12.5px;
  line-height: 1.6;
}
.search-problem > .icon {
  flex: none;
  width: 15px;
  height: 15px;
  margin-top: 3px;
}
.search-problem p {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
