<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { EffectiveConfig, StartOverrides } from '../../core/api/types.ts';
import type { ToolSwitches } from '../../core/sessionExecutionTypes.ts';
import { tr } from '../../core/i18n/tr.ts';
import { searchProviders } from '../../core/api/endpoints.ts';
import { extensionSwitchRows } from '../../extensions/settings.ts';
import Modal from '../../ui/components/Modal.vue';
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
  supportsInstructions: boolean;
  mobile: boolean;
}>();
const emit = defineEmits<{ apply: [value: StartOverrides]; close: [] }>();
const modal = ref<InstanceType<typeof Modal>>();
const title = computed(() => tr('本次会话设置', 'Settings for this session'));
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
function apply() {
  if (invalidInstructions.value || invalidCompaction.value) return;
  const changes = Object.fromEntries(
    Object.entries(tools.value).filter(([key, value]) => value !== baseTools[key as keyof ToolSwitches]),
  );
  const run: StartOverrides['run'] = {};
  if (execution.value !== (props.base.session_config?.run?.tools ?? 'Parallel')) run.tools = execution.value;
  if (background.value !== (props.base.session_config?.run?.background_tools_on_input ?? false))
    run.background_tools_on_input = background.value;
  emit('apply', {
    ...(overriding.value && props.supportsInstructions ? { custom_instructions: instructions.value } : {}),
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
  <Modal ref="modal" open :page="mobile" :title="title" content-class="start-session-settings" @close="emit('close')">
    <p class="start-settings-note" tabindex="-1" data-initial-focus>
      {{
        tr(
          '从首条消息起仅对此会话生效，不会更改全局设置。',
          'Applies to this session from the first message. Global settings stay unchanged.',
        )
      }}
    </p>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ instructionTitle }}</h3>
      </header>
      <p v-if="!supportsInstructions" class="start-settings-note">
        {{
          tr(
            '此服务器不支持单独设置本会话的附加提示词。',
            'This server does not support instructions specific to this session.',
          )
        }}
      </p>
      <template v-else>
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
      </template>
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('工具', 'Tools') }}</h3>
      </header>
      <div class="set-card">
        <ToolExecutionRow v-model="execution" />
        <ToolBackgroundRow v-model="background" />
        <BuiltinToolSettings v-model="tools" />
        <SwitchRow v-model="tools.mcp" name="MCP" :disabled="!tools.shell" />
        <SwitchRow v-model="tools.skills" name="Skill" :disabled="!tools.shell" />
      </div>
      <details v-if="extensionSwitchRows.length" class="start-settings-extensions">
        <summary>{{ tr('扩展工具', 'Extension tools') }}</summary>
        <div class="set-card">
          <ToolSwitchRows
            v-model="tools"
            :extension-rows="extensionSwitchRows"
            :search-available="searchAvailable"
            short-labels
          />
        </div>
      </details>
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
      <button type="button" class="btn ghost" @click="modal?.close()">{{ tr('取消', 'Cancel') }}</button>
      <button type="button" class="btn primary" :disabled="!!invalidCompaction || invalidInstructions" @click="apply">
        {{ tr('应用到本次会话', 'Apply to this session') }}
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
.start-settings-extensions {
  margin-top: 12px;
}
.start-settings-extensions > summary {
  cursor: pointer;
  margin-bottom: 8px;
}
</style>
