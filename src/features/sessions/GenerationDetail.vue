<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import * as api from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import { fmtBytes, fmtDateTime } from '../../core/util/fmt.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import Icon from '../../ui/components/Icon.vue';
import Markdown from '../../ui/components/Markdown.vue';
import { highlightCode } from '../../ui/codeHighlight.ts';
import SelectField from '../../domain/providers/SelectField.vue';
import CopyButton from '../../ui/components/CopyButton.vue';
import { generationText, generationToolResult, generationMessageBytes } from './generationText.ts';
import type { ContextTarget } from './panelDetail.ts';
const props = defineProps<{
  sessionId: string;
  target: ContextTarget;
  entry?: api.GenerationEntry;
  generation?: api.StoredGeneration;
  previous?: boolean;
  next?: boolean;
}>();
const emit = defineEmits<{
  back: [];
  move: [offset: number];
  entry: [entry: api.GenerationEntry];
  generation: [generation: api.StoredGeneration];
}>();
interface Detail {
  text: string;
  json: string;
  tool?: string;
  callId?: string;
  recordedAt?: number;
  bytes?: number;
  markdown?: boolean;
  result?: NonNullable<ReturnType<typeof generationToolResult>>;
}
const detail = shallowRef<Detail>();
const loading = ref(false),
  error = ref(''),
  revision = ref(0);
const body = ref<HTMLElement>();
const resultView = ref('text');
const emptyModelResult = computed(() => tr('模型可见结果为空', 'The model-visible result is empty'));
const detailText = computed(() => {
  const value = detail.value;
  if (!value) return '';
  if (resultView.value === 'json') return value.json;
  if (value.result) return resultView.value === 'model' ? value.result.model : value.result.execution;
  return value.text;
});
const highlighted = computed(() =>
  resultView.value === 'json' || resultView.value === 'execution' ? highlightCode(detailText.value, 'json') : '',
);

watch(
  [
    () => props.sessionId,
    () => props.target.entryId,
    () => props.target.generation,
    () => props.target.position,
    revision,
  ],
  async (_, __, cleanup) => {
    const controller = new AbortController();
    const { signal } = controller;
    cleanup(() => controller.abort());
    const target = props.target;
    error.value = '';
    loading.value = true;
    detail.value = undefined;
    if (body.value) body.value.scrollTop = 0;
    try {
      if (target.entryId != null) {
        const full = props.entry ?? (await api.sessionEntry(props.sessionId, target.entryId, { signal }));
        if (signal.aborted) return;
        if (!props.entry) emit('entry', full);
        const message = full.message,
          result = generationToolResult(message),
          tool = message.ToolUse ?? message.ToolResult;
        resultView.value = result ? 'model' : 'text';
        detail.value = {
          text: result ? '' : generationText(message),
          json: JSON.stringify(full, null, 2),
          tool: tool?.name,
          callId: tool?.call_id,
          recordedAt: full.recorded_at,
          bytes: generationMessageBytes(message),
          markdown: !!(message.User || message.Assistant),
          result: result ?? undefined,
        };
      } else {
        const full = props.generation?.config
          ? props.generation
          : await api.sessionGeneration(props.sessionId, target.generation, { signal });
        if (signal.aborted) return;
        if (!props.generation?.config) emit('generation', full);
        const tools = full.config?.tools ?? [];
        resultView.value = 'json';
        detail.value =
          target.position === -1
            ? { text: '', json: JSON.stringify(tools, null, 2), bytes: generationMessageBytes({ Tools: tools }) }
            : { text: '', json: JSON.stringify(full, null, 2) };
      }
    } catch (e) {
      if (!signal.aborted) error.value = describeError(e).message;
    } finally {
      if (!signal.aborted) loading.value = false;
    }
  },
  { immediate: true },
);
function detailKey(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.target !== event.currentTarget ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    window.getSelection()?.toString()
  )
    return;
  if ((event.key === 'ArrowUp' && props.previous) || (event.key === 'ArrowDown' && props.next)) {
    event.preventDefault();
    emit('move', event.key === 'ArrowUp' ? -1 : 1);
  }
}
</script>
<template>
  <section class="generation-detail" :aria-label="target.title" data-keyboard-boundary>
    <div class="generation-detail-head" data-sheet-drag-ignore>
      <button class="btn ghost icon-only" :aria-label="tr('返回', 'Back')" @click="emit('back')">
        <Icon name="arrow-left" />
      </button>
      <strong :title="target.title">{{ target.title }}</strong>
      <template v-if="previous !== undefined && target.position != null">
        <button
          class="btn ghost icon-only"
          :disabled="!previous"
          :aria-label="tr('上一条', 'Previous entry')"
          @click="emit('move', -1)"
        >
          <Icon name="chevron-up" />
        </button>
        <button
          class="btn ghost icon-only"
          :disabled="!next"
          :aria-label="tr('下一条', 'Next entry')"
          @click="emit('move', 1)"
        >
          <Icon name="chevron-down" />
        </button>
      </template>
      <CopyButton v-if="detail" :text="detailText" />
    </div>
    <div v-if="detail && target.position != null" class="generation-detail-meta">
      <strong v-if="detail.tool" class="generation-tool-name">{{ detail.tool }}</strong>
      <span v-if="detail.recordedAt">{{ fmtDateTime(detail.recordedAt) }}</span>
      <span v-if="detail.bytes != null" :title="tr('条目估算大小', 'Estimated entry size')">{{
        fmtBytes(detail.bytes)
      }}</span>
      <code v-if="detail.callId" class="generation-call-id">{{ detail.callId }}</code>
    </div>
    <div class="generation-detail-body" ref="body" tabindex="0" @keydown="detailKey">
      <p v-if="loading" class="hint">{{ tr('正在加载完整内容…', 'Loading full content…') }}</p>
      <p v-else-if="error" role="alert">
        {{ error }} <button class="btn ghost sm" @click="revision++">{{ tr('重试', 'Retry') }}</button>
      </p>
      <template v-else-if="detail">
        <div v-if="detail.result || (detail.text && detail.text !== detail.json)" class="generation-result-tabs">
          <SelectField
            segmented
            v-model="resultView"
            :aria-label="tr('内容格式', 'Content format')"
            :options="
              detail.result
                ? [
                    { value: 'model', label: tr('模型可见结果', 'Model-visible result') },
                    { value: 'execution', label: tr('执行数据', 'Execution data') },
                    { value: 'json', label: 'JSON' },
                  ]
                : [
                    { value: 'text', label: tr('正文', 'Text') },
                    ...(detail.markdown ? [{ value: 'markdown', label: tr('预览', 'Preview') }] : []),
                    { value: 'json', label: 'JSON' },
                  ]
            "
          />
        </div>
        <p v-if="resultView === 'model' && !detailText.trim()" class="hint">{{ emptyModelResult }}</p>
        <Markdown v-else-if="resultView === 'markdown'" :text="detailText" />
        <pre v-else-if="highlighted" class="generation-full-text code code-highlight" v-html="highlighted" />
        <pre v-else class="generation-full-text" :class="{ code: resultView !== 'text' }">{{ detailText }}</pre>
      </template>
    </div>
  </section>
</template>
<style scoped>
.generation-detail {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  gap: 8px;
}
.generation-detail-head {
  display: flex;
  align-items: center;
  gap: 2px;
}
.generation-detail-head strong {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
}
.generation-detail-head :deep(.btn.icon-only) {
  width: 32px;
  height: 32px;
  min-height: 32px;
  flex: none;
}
.generation-detail-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border-radius: 14px;
  padding: 12px;
  background: var(--bg-raised);
  border: 1px solid var(--line);
  user-select: text;
  overflow-wrap: anywhere;
}
.generation-detail-body :deep(.choice-capsule) {
  overflow: auto;
  scrollbar-width: none;
}
.generation-detail-body :deep(.choice-capsule > button) {
  font-size: 12px;
  padding: 4px 8px;
}
.generation-detail-meta {
  max-height: 23%;
  overflow: auto;
}
.generation-tool-name {
  overflow-wrap: anywhere;
}
.generation-result-tabs {
  margin-bottom: 12px;
}
.generation-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding-inline: 5px;
  font-size: 12px;
  color: var(--fg-subtle);
}
.generation-call-id {
  user-select: all;
  overflow-wrap: anywhere;
}
.generation-full-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  line-height: 1.65;
}
.generation-full-text.code {
  font: 13px/1.6 var(--mono);
}
</style>
