<script setup lang="ts">
import { computed, nextTick, onMounted, provide, ref, watch } from 'vue';
import { prefs } from '../../core/state/prefsSlice.ts';
import Icon from '../../ui/components/Icon.vue';
import Markdown from '../references/ReferenceMarkdown.vue';
import { replyContextKey } from '../references/context.ts';
import MessageContext from './entries/MessageContext.vue';
import { askBtw, btwSession, clearBtw, stopBtw, saveBtw, type BtwTurn } from './btwSessions.ts';
import type { Exchange } from './sideChatDocument.ts';
import { tr } from '../../core/i18n/tr.ts';
import { isSendKey } from '../../ui/sendKey.ts';
import { useAutoGrow } from './useAutoGrow.ts';

const props = defineProps<{ sessionId: string; recorded?: Exchange[]; mobile?: boolean; active?: boolean }>();
// A temporary conversation isn't a source of durable main-chat message coordinates.
provide(replyContextKey, undefined);
const state = computed(() => btwSession(props.sessionId));
const turns = computed<BtwTurn[]>(
  () =>
    props.recorded?.map((t) => ({
      ...t,
      busy: false,
      saved: true,
      saving: false,
      error: '',
      saveError: '',
    })) ?? state.value.turns,
);
const busy = computed(() => !props.recorded && state.value.busy);
const canClear = computed(() => !busy.value && !turns.value.some((t) => t.saving || t.saveError));
const log = ref<HTMLElement>();
const inputRef = ref<HTMLTextAreaElement>();
useAutoGrow(() => inputRef.value, [() => !props.recorded && state.value.draft, () => props.active], {
  mobile: () => !!props.mobile,
  fixed: () => false,
});
function scrollToBottom(force = false) {
  const el = log.value;
  if (!el || props.recorded) return;
  const follow = force || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  void nextTick(() => {
    if (follow && log.value === el) el.scrollTop = el.scrollHeight;
  });
}
onMounted(() => scrollToBottom(true));
watch(
  () => turns.value.length,
  () => scrollToBottom(true),
);
watch(
  () => turns.value.at(-1)?.answer,
  () => scrollToBottom(),
);
watch(
  () => props.active,
  (active) => {
    if (active) scrollToBottom(true);
  },
);
watch(
  () => !props.recorded && state.value.quote,
  (quote) => {
    if (quote) void nextTick(focus);
  },
);
function submitQuestion() {
  const current = state.value;
  if (askBtw(props.sessionId, current.draft, current.quote || undefined)) {
    current.draft = '';
    current.quote = '';
    focus();
  }
}
function focus() {
  inputRef.value?.focus({ preventScroll: true });
}
function onKeydown(event: KeyboardEvent) {
  if (!isSendKey(event, prefs.sendOnEnter.value)) return;
  event.preventDefault();
  submitQuestion();
}
defineExpose({ focus });
</script>

<template>
  <section class="ask-context">
    <div ref="log" class="ask-log chatlog" role="log" :aria-label="tr('临时对话', 'Side chat')">
      <div v-if="!turns.length" class="ask-empty">
        <Icon name="side-question" :size="30" />
        <h3>{{ tr('临时对话', 'Side chat') }}</h3>
      </div>
      <div v-for="turn in turns" :key="turn.id" class="ask-turn">
        <MessageContext :text="turn.question" kind="user">
          <div class="entry user">
            <div class="bubble">
              <blockquote v-if="turn.quote" class="ask-quote">{{ turn.quote }}</blockquote>
              <span data-selectable-text>{{ turn.question }}</span>
            </div>
          </div>
        </MessageContext>
        <MessageContext :text="turn.answer" kind="assistant">
          <div class="entry assistant">
            <div class="body">
              <Markdown data-selectable-text v-if="turn.answer" :text="turn.answer" :streaming="turn.busy" />
              <span v-else-if="turn.busy" class="ask-thinking">
                <Icon name="loader-circle" class="spin" />{{ tr('正在回答…', 'Answering…') }}
              </span>
              <p v-if="turn.error" class="ask-error" role="alert">{{ turn.error }}</p>
              <p v-if="turn.saveError" class="ask-error" role="alert">
                {{ turn.saveError }}
                <button class="btn ghost" @click="saveBtw(sessionId, turn)">{{ tr('重试保存', 'Retry save') }}</button>
              </p>
            </div>
          </div>
        </MessageContext>
      </div>
    </div>
    <form v-if="!recorded" class="composer ask-composer" @submit.prevent="submitQuestion">
      <div v-if="state.quote" class="ask-pending">
        <Icon name="quote" :size="15" />
        <span :title="state.quote">{{ state.quote }}</span>
        <button
          type="button"
          class="btn ghost icon-only sm"
          :aria-label="tr('移除引用', 'Remove quote')"
          @click="
            state.quote = '';
            focus();
          "
        >
          <Icon name="x" :size="14" />
        </button>
      </div>
      <div class="composer-editor">
        <button
          v-if="turns.length"
          type="button"
          class="btn ghost icon-only ask-new"
          :disabled="!canClear"
          :title="tr('新建临时对话', 'New side chat')"
          :aria-label="tr('新建临时对话', 'New side chat')"
          @click="
            clearBtw(sessionId);
            focus();
          "
        >
          <Icon name="new-session" :size="18" />
        </button>
        <textarea
          ref="inputRef"
          v-model="state.draft"
          class="composer-input"
          data-initial-focus
          data-focus-input
          rows="1"
          :aria-label="tr('输入临时对话问题', 'Enter a side question')"
          :placeholder="tr('顺便问一下…', 'Ask a side question…')"
          @keydown="onKeydown"
        />
        <button
          v-if="busy"
          type="button"
          class="send-btn stop"
          :aria-label="tr('停止回答', 'Stop answering')"
          @click="stopBtw(sessionId)"
        >
          <Icon name="square" />
        </button>
        <button
          v-else
          type="submit"
          class="send-btn"
          :disabled="!state.draft.trim()"
          :aria-label="tr('发送问题', 'Send question')"
        >
          <Icon name="arrow-up" class="send-arrow" />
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
  min-width: 0;
  background: var(--bg);
}
.ask-log {
  padding: 18px clamp(12px, 4%, 24px) 4px;
  min-width: 0;
}
.ask-empty {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--fg-subtle);
}
.ask-empty h3 {
  margin: 0;
  font-size: 15px;
  color: var(--fg-muted);
  font-weight: 500;
}
.ask-turn .body {
  min-width: 0;
}
.ask-quote,
.ask-pending {
  margin: 0 0 8px;
  border-left: 2px solid var(--accent);
  padding-left: 9px;
  color: var(--fg-muted);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.ask-quote {
  max-height: 9em;
  overflow: auto;
}
.ask-pending {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ask-pending span {
  flex: 1;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.ask-thinking {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-subtle);
  font-size: 13px;
}
.ask-error {
  margin: 8px 0 0;
  color: var(--err);
  font-size: 13px;
}
.ask-composer {
  margin: 6px 12px 12px;
  padding: 10px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 18px;
  box-shadow: 0 5px 20px rgb(0 0 0 / 12%);
}
.ask-composer:focus-within {
  border-color: var(--accent);
}
.ask-composer .composer-editor {
  display: flex;
  align-items: flex-end;
}
.ask-composer .ask-new {
  width: 34px;
  height: 34px;
  min-height: 34px;
  color: var(--fg-muted);
}
.ask-composer .composer-editor textarea.composer-input {
  padding-block: 7px;
  color: var(--fg);
}
</style>
