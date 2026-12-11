<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { prefs } from '../../core/state/prefsSlice.ts';
import Icon from '../../ui/components/Icon.vue';
import Markdown from '../references/ReferenceMarkdown.vue';
import MessageContext from './entries/MessageContext.vue';
import { askBtw, btwSession, clearBtw, stopBtw, saveBtw } from './btwSessions.ts';
import { tr } from '../../core/i18n/tr.ts';
import { isSendKey } from '../../ui/sendKey.ts';
const props = defineProps<{ sessionId: string; hidden?: boolean; externalInput?: boolean }>();
const state = computed(() => btwSession(props.sessionId));
const turns = computed(() => state.value.turns);
const busy = computed(() => state.value.busy);
const canClear = computed(
  () => turns.value.length > 0 && !busy.value && !turns.value.some((turn) => turn.saving || turn.saveError),
);
const question = ref('');
const log = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLTextAreaElement | null>(null);

function scrollToBottom(force = false) {
  const el = log.value;
  if (!el) return;
  const follow = force || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  void nextTick(() => {
    if (follow && log.value === el) el.scrollTop = el.scrollHeight;
  });
}

onMounted(() => {
  if (turns.value.length) scrollToBottom(true);
});
watch(
  () => turns.value.length,
  (len, prev) => {
    if (len > (prev ?? 0)) scrollToBottom(true);
  },
);
watch(
  () => turns.value.at(-1)?.answer,
  () => scrollToBottom(false),
);
function submitQuestion(value?: string) {
  const accepted = askBtw(props.sessionId, value ?? question.value);
  if (accepted) question.value = '';
  return accepted;
}
function stopAnswer() {
  stopBtw(props.sessionId);
}
function clearContext() {
  if (canClear.value) clearBtw(props.sessionId);
}
function focus() {
  inputRef.value?.focus({ preventScroll: true });
}
function onKeydown(event: KeyboardEvent) {
  if (!isSendKey(event, prefs.sendOnEnter.value)) return;
  event.preventDefault();
  submitQuestion();
}
defineExpose({ submitQuestion, stopAnswer, focus, busy });
</script>

<template>
  <section class="ask-context" :class="{ 'external-input': externalInput }">
    <div ref="log" class="ask-log chatlog" role="log" :aria-label="tr('Side Question 问答', 'Side Question conversation')">
      <div v-if="!turns.length" class="ask-empty">
        <span class="ask-empty-icon"><Icon name="side-question" :size="22" /></span>
        <h3>Side Question</h3>
        <p>
          {{
            tr(
              '基于当前会话上下文临时提问，不打断主对话；也可在命令面板输入 btw 随时呼出，回答完成后自动保存到文件库。',
              'Ask a quick question using this session’s context without interrupting the main chat. You can also run `btw` anytime; completed answers are saved to Library.',
            )
          }}
        </p>
      </div>
      <div v-for="turn in turns" :key="turn.id" class="ask-turn">
        <MessageContext :text="turn.question" kind="user">
          <div class="entry user">
            <div data-selectable-text class="bubble">{{ turn.question }}</div>
          </div>
        </MessageContext>
        <MessageContext :text="turn.answer" kind="assistant">
          <div class="entry assistant">
            <div class="body">
              <Markdown data-selectable-text v-if="turn.answer" :text="turn.answer" :streaming="turn.busy" />
              <span v-else-if="turn.busy" class="ask-thinking"
                ><Icon name="loader-circle" class="spin" />{{ tr('正在回答…', 'Answering…') }}</span
              >
              <p v-if="turn.error" class="ask-error" role="alert">{{ turn.error }}</p>
              <p v-if="turn.saving || turn.saved" class="ask-save" role="status">
                {{ turn.saving ? tr('正在保存到库…', 'Saving to library…') : tr('已保存到库', 'Saved to library') }}
              </p>
              <p v-if="turn.saveError" class="ask-error" role="alert">
                {{ turn.saveError }}
                <button class="btn ghost" @click="saveBtw(sessionId, turn)">{{ tr('重试保存', 'Retry save') }}</button>
              </p>
            </div>
          </div>
        </MessageContext>
      </div>
    </div>
    <form v-if="!externalInput" class="ask-composer" @submit.prevent="submitQuestion()">
      <textarea
        ref="inputRef"
        v-model="question"
        data-initial-focus
        data-focus-input
        rows="2"
        :aria-label="tr('输入 Side Question', 'Enter a side question')"
        :placeholder="tr('顺便问一下…', 'Ask a side question…')"
        @keydown="onKeydown"
      />
      <div class="ask-actions">
        <button
          v-if="turns.length"
          type="button"
          class="btn ghost icon-only sm ask-clear-btn"
          :disabled="!canClear"
          :title="tr('清除 Side Question 上下文', 'Clear Side Question context')"
          :aria-label="tr('清除 Side Question 上下文', 'Clear Side Question context')"
          @click="clearContext"
        >
          <Icon name="trash-2" :size="15" />
        </button>
        <span class="ask-hint">{{
          tr('切换或关闭标签页不中断生成，完成后自动保存到库', 'Keeps answering in background; saves to Library')
        }}</span>
        <button
          v-if="busy"
          type="button"
          class="send-btn stop"
          :aria-label="tr('停止回答', 'Stop answering')"
          @click="stopAnswer"
        >
          <Icon name="square" />
        </button>
        <button
          v-else
          type="submit"
          class="send-btn"
          :disabled="!question.trim()"
          :aria-label="tr('发送问题', 'Send question')"
        >
          <Icon name="send" />
        </button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.ask-context {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}
.ask-log {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 18px 16px;
  background: var(--bg);
}
.ask-empty {
  margin: auto;
  max-width: 300px;
  padding: 24px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
}
.ask-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--bg-raised);
  border: 1px solid var(--line);
  color: var(--fg-muted);
}
.ask-empty h3 {
  margin: 4px 0 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--fg);
}
.ask-empty p {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--fg-subtle);
}
.ask-turn + .ask-turn {
  margin-top: 2px;
}
.ask-turn .entry {
  padding-bottom: 14px;
}
.ask-turn .entry.user .bubble {
  max-width: 100%;
}
.ask-turn .entry.assistant .body {
  min-width: 0;
}
.ask-thinking {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-subtle);
  font-size: 13px;
}
.ask-thinking .icon {
  width: 14px;
  height: 14px;
}
.ask-save {
  color: var(--fg-subtle);
  font-size: 12px;
}
.ask-error {
  margin: 8px 0 0;
  color: var(--err);
  font-size: 13px;
  line-height: 1.6;
}
.ask-composer {
  flex: none;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
  background: var(--bg-raised);
  padding: 10px 14px 8px;
}
.ask-composer:focus-within {
  border-top-color: var(--accent);
}
.ask-composer textarea {
  width: 100%;
  min-height: 48px;
  max-height: 120px;
  resize: none;
  overflow-y: auto;
  border: 0;
  outline: 0;
  background: transparent;
  padding: 2px 0 4px;
  font-size: 14.5px;
  line-height: 1.55;
}
.ask-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}
.ask-clear-btn {
  flex: none;
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  color: var(--fg-subtle);
}
.ask-clear-btn:hover:not(:disabled) {
  color: var(--fg);
}
.ask-hint {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--fg-subtle);
}
@media (max-width: 899px) {
  .ask-log {
    padding: 12px 16px 16px;
  }
  .ask-turn .entry {
    padding-bottom: 12px;
  }
}
</style>
