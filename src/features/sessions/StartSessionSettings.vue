<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { EffectiveConfig, StartOverrides } from '../../core/api/types.ts';
import type { ToolSwitches } from '../../core/sessionExecutionTypes.ts';
import { tr } from '../../core/i18n/tr.ts';
import { searchProviders } from '../../core/api/endpoints.ts';
import { extensionSwitchRows } from '../../extensions/settings.ts';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import ToolSettingsEntry from '../../domain/settings/ToolSettingsEntry.vue';
import ToolSettingsDialog from '../../domain/settings/ToolSettingsDialog.vue';
import BuiltinToolSettings from '../../domain/settings/BuiltinToolSettings.vue';
import ToolSwitchRows from '../../domain/settings/ToolSwitchRows.vue';
import ToolExecutionRow from '../../domain/settings/ToolExecutionRow.vue';
import ToolBackgroundRow from '../../domain/settings/ToolBackgroundRow.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import CompactionRows from '../../domain/settings/CompactionRows.vue';
import '../../domain/settings/settings.css';

const props = defineProps<{
  base: EffectiveConfig;
  value: StartOverrides;
  mobile: boolean;
}>();
const emit = defineEmits<{ apply: [value: StartOverrides]; close: [] }>();
const modal = ref<InstanceType<typeof Modal>>();
const title = computed(() => tr('设置', 'Settings'));
const sessionNameTitle = computed(() => tr('会话名称', 'Session title'));
const sessionName = ref(props.value.name ?? '');
const instructionTitle = computed(() => tr('附加系统提示词', 'Additional system instructions'));
const overriding = ref(props.value.custom_instructions !== undefined);
const instructions = ref(props.value.custom_instructions ?? props.base.defaults.instructions ?? '');
function useDefaultInstructions() {
  overriding.value = false;
  instructions.value = props.base.defaults.instructions ?? '';
}
const baseTools = props.base.defaults.tools ?? ({} as ToolSwitches);
const tools = ref<ToolSwitches>({ ...baseTools, ...props.value.tools });
const execution = ref(props.value.run?.tools ?? props.base.session_config?.run?.tools ?? 'Parallel');
const background = ref(
  props.value.run?.background_tools_on_input ?? props.base.session_config?.run?.background_tools_on_input ?? false,
);
const baseCompaction = props.base.session_config?.compaction ?? null;
const copyCompaction = (value: StartOverrides['compaction']) => (value ? JSON.parse(JSON.stringify(value)) : null);
const fallbackCompaction = { trigger_tokens: 100_000, target_tokens: 60_000, segment_tokens: 30_000 };
const compaction = ref(copyCompaction(props.value.compaction === undefined ? baseCompaction : props.value.compaction));
const autoCompact = computed({
  get: () => !!compaction.value,
  set: (on: boolean) => {
    compaction.value = on ? copyCompaction(baseCompaction ?? fallbackCompaction) : null;
  },
});
const searchAvailable = ref<boolean | null>(null);
const extensionsOpen = ref(false);
onMounted(() => {
  void searchProviders()
    .then((result) => (searchAvailable.value = result.available))
    .catch(() => {});
});
const invalidInstructions = computed(
  () => overriding.value && new TextEncoder().encode(instructions.value).length > 65536,
);
const invalidCompaction = computed(() => {
  const value = compaction.value;
  return (
    value &&
    (![value.trigger_tokens, value.target_tokens, value.segment_tokens].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
      value.target_tokens >= value.trigger_tokens)
  );
});
const hasChanges = computed(() => {
  if (Object.keys(props.value).length > 0) return true;
  if (sessionName.value.trim()) return true;
  if (overriding.value) return true;
  if (Object.entries(tools.value).some(([key, value]) => value !== baseTools[key as keyof ToolSwitches])) return true;
  if (execution.value !== (props.base.session_config?.run?.tools ?? 'Parallel')) return true;
  if (background.value !== (props.base.session_config?.run?.background_tools_on_input ?? false)) return true;
  return JSON.stringify(compaction.value) !== JSON.stringify(baseCompaction);
});
function resetDefaults() {
  sessionName.value = '';
  useDefaultInstructions();
  tools.value = { ...baseTools };
  execution.value = props.base.session_config?.run?.tools ?? 'Parallel';
  background.value = props.base.session_config?.run?.background_tools_on_input ?? false;
  compaction.value = copyCompaction(baseCompaction);
  emit('apply', {});
  void modal.value?.close();
}
function apply() {
  if (invalidInstructions.value || invalidCompaction.value) return;
  const changes = Object.fromEntries(
    Object.entries(tools.value).filter(([key, value]) => value !== baseTools[key as keyof ToolSwitches]),
  );
  const run: StartOverrides['run'] = {};
  if (execution.value !== (props.base.session_config?.run?.tools ?? 'Parallel')) run.tools = execution.value;
  if (background.value !== (props.base.session_config?.run?.background_tools_on_input ?? false))
    run.background_tools_on_input = background.value;
  const trimmedName = sessionName.value.trim();
  emit('apply', {
    ...(trimmedName ? { name: trimmedName } : {}),
    ...(overriding.value ? { custom_instructions: instructions.value } : {}),
    ...(Object.keys(changes).length ? { tools: changes } : {}),
    ...(Object.keys(run).length ? { run } : {}),
    ...(JSON.stringify(compaction.value) !== JSON.stringify(baseCompaction)
      ? { compaction: compaction.value ? { ...compaction.value } : null }
      : {}),
  });
  void modal.value?.close();
}
</script>

<template>
  <Modal
    ref="modal"
    open
    compact
    :sheet="mobile"
    :title="title"
    content-class="start-session-settings settings-editor"
    @close="emit('close')"
  >
    <template #compact-heading>
      <div class="dialog-topline start-settings-heading">
        <h2 aria-hidden="true">{{ title }}</h2>
        <button type="button" class="btn ghost icon-only" :aria-label="tr('关闭', 'Close')" @click="modal?.close()">
          <Icon name="x" />
        </button>
      </div>
    </template>
    <p class="start-settings-note" tabindex="-1" data-initial-focus>
      {{
        tr('仅对此新会话生效，不会更改全局设置。', 'Applies only to this new session. Global settings stay unchanged.')
      }}
    </p>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ sessionNameTitle }}</h3>
      </header>
      <input
        v-model="sessionName"
        type="text"
        class="input start-settings-name"
        :aria-label="sessionNameTitle"
        :placeholder="tr('留空则根据首条消息自动命名', 'Leave blank to name from the first message')"
        maxlength="120"
      />
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ instructionTitle }}</h3>
      </header>
      <div class="instruction-controls">
        <button type="button" class="btn ghost sm" :aria-pressed="!overriding" @click="useDefaultInstructions">
          {{ tr('使用全局默认', 'Use global defaults') }}
        </button>
        <button
          type="button"
          class="btn ghost sm"
          @click="
            overriding = true;
            instructions = '';
          "
        >
          {{ tr('清空本次提示词', 'Clear for this session') }}
        </button>
      </div>
      <textarea
        class="input start-settings-instructions"
        :aria-label="instructionTitle"
        :value="instructions"
        :placeholder="tr('此会话不附加提示词', 'No additional instructions')"
        @input="
          overriding = true;
          instructions = ($event.target as HTMLTextAreaElement).value;
        "
      />
      <p v-if="invalidInstructions" class="start-settings-note" role="alert">
        {{ tr('提示词不能超过 64 KiB。', 'Instructions cannot exceed 64 KiB.') }}
      </p>
      <p v-else class="start-settings-note" aria-live="polite">
        {{
          !overriding
            ? tr('发送时复制当前全局默认值。', 'Copy the current global default when sending.')
            : instructions === ''
              ? tr('本会话不使用任何附加提示词。', 'This session will not use additional instructions.')
              : tr('使用本次自定义内容。', 'Use these custom instructions for this session.')
        }}
      </p>
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('工具', 'Tools') }}</h3>
      </header>
      <div class="set-card">
        <ToolExecutionRow v-model="execution" />
        <ToolBackgroundRow v-model="background" />
        <BuiltinToolSettings v-model="tools" />
        <SwitchRow icon="mcp" v-model="tools.mcp" name="MCP" :disabled="!tools.shell" />
        <SwitchRow icon="skill" v-model="tools.skills" name="Skill" :disabled="!tools.shell" />
        <ToolSettingsEntry
          v-if="extensionSwitchRows.length"
          :title="tr('扩展工具', 'Extension tools')"
          icon="extensions"
          @click="extensionsOpen = true"
        />
      </div>
      <ToolSettingsDialog
        :open="extensionsOpen"
        :title="tr('扩展工具', 'Extension tools')"
        @close="extensionsOpen = false"
      >
        <ToolSwitchRows
          v-model="tools"
          :extension-rows="extensionSwitchRows"
          :search-available="searchAvailable"
          short-labels
        />
      </ToolSettingsDialog>
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('上下文压缩', 'Context compaction') }}</h3>
      </header>
      <div class="set-card">
        <SwitchRow v-model="autoCompact" :name="tr('自动压缩', 'Compact automatically')" />
        <CompactionRows v-if="compaction" :value="compaction" inline />
      </div>
      <p v-if="invalidCompaction" class="start-settings-note" role="alert">
        {{ tr('请输入正整数，目标值要小于触发阈值。', 'Use positive integers and a target below the threshold.') }}
      </p>
    </section>
    <template #footer>
      <button type="button" class="btn ghost start-settings-reset" :disabled="!hasChanges" @click="resetDefaults">
        {{ tr('恢复默认', 'Reset defaults') }}
      </button>
      <button type="button" class="btn ghost" @click="modal?.close()">{{ tr('取消', 'Cancel') }}</button>
      <button type="button" class="btn primary" :disabled="!!invalidCompaction || invalidInstructions" @click="apply">
        {{ tr('应用', 'Apply') }}
      </button>
    </template>
  </Modal>
</template>

<style scoped>
.start-settings-note {
  color: var(--fg-muted);
  line-height: 1.5;
  margin: 0 0 12px;
  font-size: 13px;
}
.start-settings-name {
  display: block;
  width: 100%;
}
.start-settings-instructions {
  display: block;
  width: 100%;
  min-height: 104px;
  resize: vertical;
  margin-bottom: 8px;
}
.instruction-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}
.instruction-controls [aria-pressed='true'] {
  color: var(--accent);
  background: var(--bg-sunken);
}
/* Keep the title and actions in the same surface as the grouped settings. */
:global(.modal-card.start-session-settings:not(.modal-sheet)) {
  width: min(94vw, 37rem);
  max-height: min(84dvh, 46rem);
  border: 0;
  border-radius: 20px;
  background: var(--bg);
}
.start-settings-heading {
  margin-bottom: 4px;
}
.start-settings-heading .btn {
  flex: none;
}
.start-settings-reset {
  margin-right: auto;
}
</style>
