<script setup lang="ts">
import { computed, ref, watch, nextTick, defineAsyncComponent } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
import Icon from '../../../ui/components/Icon.vue';
import { useWorkspaceState } from '../../../ui/composables/useWorkspaceState.ts';
import { saveBlob } from '../../../ui/download.ts';
import { toast } from '../../../ui/toast.ts';
import { selections, sameAnswer, tree, type Answer, type Row } from './tree.ts';
import { useElicit } from './useElicit.ts';
const props = defineProps<{ session: string; enabled?: boolean; active: boolean; fileId?: string; blobId?: string }>();
const ElicitSource = defineAsyncComponent(() => import('./ElicitSource.vue'));
const raw = ref(false);
const emit = defineEmits<{ settings: []; documentTitle: [title: string] }>();
const {
  files,
  doc,
  supportsMulti,
  busy,
  saving,
  blocked,
  error,
  conflict,
  fetchFile,
  choose,
  mutate,
  retry,
  reload,
  more,
  asked,
} = useElicit(props);
defineExpose({
  showJson() {
    raw.value = true;
  },
  canShowJson: computed(() => !!doc.value && !saving.value),
});
watch(
  () => doc.value?.title,
  (title) => {
    if (title && props.fileId) emit('documentTitle', title);
  },
);
const title = ref(''),
  upload = ref<HTMLInputElement>(),
  body = ref<HTMLElement>();
const labels = computed(() => ({
  uncertain: tr('不确定', 'Not sure'),
  indifferent: tr('无所谓', 'No preference'),
  none_of_these: tr('都不像', 'None fit'),
}));
const specials = ['uncertain', 'indifferent', 'none_of_these'] as const;

const state = computed(() => (doc.value ? tree(doc.value) : null));
const focusId = ref(''),
  editing = ref(false),
  draftQ = ref(''),
  draftA = ref('');
const row = computed(() => {
  const chosen = state.value?.byId.get(focusId.value);
  return chosen?.active ? chosen : state.value?.next;
});
const current = computed(() => row.value?.node);
const position = computed(() =>
  row.value ? state.value!.active.indexOf(row.value) : (state.value?.active.length ?? 0),
);
const previous = computed(() => state.value?.active[position.value - 1]);
const following = computed(() => state.value?.active[position.value + 1]);
// The input mode belongs to this workspace document, not to an answer.
// Navigating only replaces the draft; never infer the mode from old choices.
const preferences = useWorkspaceState('elicit-input', () => `${props.session}/${doc.value?.id ?? ''}`, {
  multi: false,
});
const multi = computed(() => supportsMulti.value && preferences.value.multi);
const draft = ref<string[]>([]);
const checked = computed(() => (multi.value ? draft.value : selections(row.value?.answer)));
function toggleMulti() {
  preferences.value.multi = !multi.value;
  draft.value = selections(row.value?.answer).slice();
}
function option(value: string, extend = false) {
  if (extend && supportsMulti.value && !multi.value) toggleMulti();
  if (!multi.value) return pick({ kind: 'preference', selected: value });
  // Appending new questions should not displace a pending selection.
  if (current.value) focusId.value = current.value.id;
  draft.value = draft.value.includes(value) ? draft.value.filter((v) => v !== value) : [...draft.value, value];
}
const canAdvance = computed(() =>
  multi.value
    ? (draft.value.length > 0 || (!!row.value?.answer && !row.value.answer.selected)) && !busy.value && !error.value
    : !!following.value || !!row.value?.answer,
);
function advance() {
  if (!canAdvance.value) return;
  if (!multi.value || !draft.value.length) return show(following.value);

  const values = current.value?.options.filter((v) => draft.value.includes(v));
  if (values?.length) pick({ kind: 'preference', selected: values.length === 1 ? values[0] : values });
}
watch([() => doc.value?.id, () => current.value?.id, () => JSON.stringify(row.value?.answer)], () => {
  draft.value = selections(row.value?.answer).slice();
  editing.value = false;
});
const pane = ref<HTMLElement>();
function toTop() {
  void nextTick(() => {
    if (body.value) body.value.scrollTop = 0;
  });
}
function show(r?: Row) {
  focusId.value = r?.node.id ?? '';
  editing.value = false;
  toTop();
  pane.value?.focus({ preventScroll: true });
}
watch(
  () => doc.value?.id,
  () => {
    focusId.value = '';
    toTop();
  },
);
function decide(a: Answer | null) {
  if (!current.value || busy.value || error.value) return;
  const id = current.value.id;
  const oldCount = state.value?.answered.length ?? 0;
  const old = row.value?.answer;
  if (sameAnswer(old, a)) {
    return show(following.value);
  }
  choose({ id, answer: a });
  const after = state.value!;
  const dropped = oldCount - after.answered.length - (a ? 0 : 1);
  if (dropped > 0)
    toast(
      tr(
        `已收起 ${dropped} 个旧分支判断，改回可恢复`,
        `${dropped} choices moved off this path. Switch back to restore them.`,
      ),
    );
  // The closest unanswered descendant takes priority even when reviewing a later root.
  const start = after.rows.findIndex((r) => r.node.id === id);
  let next: Row | undefined;
  for (let i = start + 1; i < after.rows.length; i++) {
    const r = after.rows[i]!;
    if (r.depth <= after.rows[start]!.depth) break;
    if (r.active && !r.answer) {
      next = r;
      break;
    }
  }
  show(a ? next : after.byId.get(id));
}
function pick(a: Answer) {
  const old = row.value?.answer;
  // Re-selecting a choice must not erase a separately written note.
  decide({ ...a, question: old?.question, note: old?.kind === 'custom' ? undefined : old?.note });
}
function edit(r: Row) {
  show(r);
  draftQ.value = r.answer?.question ?? r.node.question;
  draftA.value = r.answer?.note ?? '';
  editing.value = true;
}
function saveEdit() {
  const n = current.value;
  const q = draftQ.value.trim(),
    note = draftA.value.trim();
  if (!n || !q) return;
  const a = row.value?.answer;
  const sameQuestion = q === (a?.question ?? n.question);
  const choices = multi.value ? n.options.filter((opt) => draft.value.includes(opt)) : [];
  const choice: Answer =
    sameQuestion && choices.length
      ? { kind: 'preference', selected: choices.length === 1 ? choices[0] : choices }
      : sameQuestion && a && a.kind !== 'custom'
        ? { kind: a.kind, selected: a.selected }
        : { kind: note ? 'custom' : 'uncertain' };
  decide({ ...choice, question: q !== n.question ? q : undefined, note: note || undefined });
}
function onKey(e: KeyboardEvent) {
  if (
    e.isComposing ||
    e.repeat ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    editing.value ||
    !current.value ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  const opt = current.value.options[Number(e.key) - 1];
  if (opt && /^[1-8]$/.test(e.key)) {
    option(opt);
    pane.value?.focus({ preventScroll: true });
  } else if (e.key === 'Enter' && multi.value && !(e.target instanceof HTMLButtonElement)) advance();
  else if (e.key === '0') pick({ kind: 'uncertain' });
  else if (e.key === 'ArrowRight' && canAdvance.value) advance();
  else if (e.key === 'ArrowLeft' && previous.value) show(previous.value);
  else return;
  e.preventDefault();
  e.stopPropagation();
}
function download() {
  if (doc.value)
    saveBlob(
      new Blob([JSON.stringify(doc.value)], { type: 'application/json' }),
      `${doc.value.title.replace(/[\\/:*?"<>|]/g, '-')}.elicit.json`,
    );
}
async function load(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw Error();
    const document = JSON.parse(await file.text());
    await mutate({ action: 'import', document });
  } catch {
    error.value = tr('文件格式错误或超过 8 MiB', 'Invalid file or larger than 8 MiB');
  }
}
async function create() {
  if (!title.value.trim()) return;
  const d = await mutate({ action: 'create', title: title.value.trim() });
  if (d) title.value = '';
}
</script>
<template>
  <section ref="pane" class="elicit-pane" tabindex="-1" @keydown="onKey">
    <div v-if="!enabled" class="empty">
      <Icon name="elicit" :size="26" />
      <p>{{ tr('请在会话设置中启用意图探索', 'Enable Elicit in session settings') }}</p>
      <button class="btn sm" @click="$emit('settings')">{{ tr('会话设置', 'Settings') }}</button>
    </div>
    <template v-else>
      <div v-if="error" class="warning" role="alert">
        <span>{{ error }}</span><button
          v-if="fileId && conflict"
          class="btn ghost icon-only sm"
          :aria-label="tr('导出本地选择', 'Export local choices')"
          @click="download"
        >
          <Icon name="download" :size="16" /></button
        ><button v-if="conflict" class="btn sm" @click="reload">
          {{ tr('读取最新版', 'Reload latest') }}</button
        ><button v-else class="btn sm" @click="retry">{{ tr('重试', 'Retry') }}</button>
      </div>
      <template v-if="doc && state">
        <div v-if="!fileId" class="bar">
          <button
            class="btn ghost icon-only sm"
            :disabled="blocked"
            :aria-label="tr('所有探索', 'All files')"
            @click="fetchFile()"
          >
            <Icon name="arrow-left" :size="16" />
          </button>
          <strong>{{ doc.title }}</strong>
          <button
            class="btn ghost icon-only sm"
            :disabled="saving"
            :title="tr('查看原始 JSON', 'View raw JSON')"
            :aria-label="tr('查看原始 JSON', 'View raw JSON')"
            @click="raw = true"
          >
            <Icon name="json" :size="16" />
          </button>
          <button class="btn ghost icon-only sm" :aria-label="tr('导出文件', 'Export file')" @click="download">
            <Icon name="download" :size="16" />
          </button>
        </div>
        <ElicitSource v-if="raw" :key="doc.id" :doc="doc" :session="session" :blob-id="blobId" @close="raw = false" />
        <div ref="body" class="scroll ask">
          <template v-if="row && current">
            <form v-if="editing" class="editor" @submit.prevent="saveEdit">
              <label class="field"
                ><span>{{ tr('问题', 'Question') }}</span
                ><textarea class="textarea" v-model="draftQ" rows="3" required />
              </label>
              <label class="field"
                ><span>{{ tr('补充或改写回答', 'Add a note or rewrite your answer') }}</span
                ><textarea
                  class="textarea"
                  rows="4"
                  v-model="draftA"
                  :placeholder="tr('也可以留空表示不确定', 'Leave blank if unsure')"
                />
              </label>
              <p>
                {{
                  tr(
                    '改题后，原问题的后续分支将收起，不会删除。',
                    'Rewriting the question sets its old branches aside without deleting them.',
                  )
                }}
              </p>
              <div class="actions">
                <button class="btn ghost sm" type="button" @click="editing = false">
                  {{ tr('取消', 'Cancel') }}</button><button
                  v-if="row.answer"
                  type="button"
                  class="btn sm"
                  @click="decide(null)"
                >
                  {{ tr('清除判断', 'Clear') }}</button
                ><button class="btn primary sm" :disabled="!draftQ.trim() || busy">{{ tr('保存', 'Save') }}</button>
              </div>
            </form>
            <div v-else class="question">
              <div class="question-tools">
                <h3 aria-live="polite">{{ row.answer?.question ?? current.question }}</h3>
                <button v-if="supportsMulti" class="btn ghost sm multi" :aria-pressed="multi" @click="toggleMulti">
                  <Icon name="check-square" :size="15" />{{ tr('多选', 'Multi-select') }}
                </button>
                <button
                  class="btn ghost sm icon-only"
                  :title="tr('修改问题或补充回答', 'Edit question or answer')"
                  :aria-label="tr('修改问题或补充回答', 'Edit question or answer')"
                  @click="edit(row)"
                >
                  <Icon name="pencil" :size="15" />
                </button>
              </div>
              <p v-if="row.answer?.note" class="note">{{ row.answer.note }}</p>
              <div :key="current.id" class="options">
                <button
                  v-for="(opt, i) in current.options"
                  :key="i"
                  class="option"
                  :aria-pressed="checked.includes(opt)"
                  :disabled="busy || !!error"
                  @click="option(opt, $event.ctrlKey || $event.metaKey)"
                >
                  <kbd>{{ i + 1 }}</kbd><span>{{ opt }}</span
                  ><i v-if="multi" class="box" aria-hidden="true"
                    ><Icon v-if="checked.includes(opt)" name="check" :size="13"
                  /></i>
                  <Icon v-else :name="checked.includes(opt) ? 'check' : 'chevron-right'" :size="16" />
                </button>
              </div>
              <div class="specials">
                <button
                  v-for="key in specials"
                  :key="key"
                  :aria-pressed="!checked.length && row.answer?.kind === key"
                  :disabled="busy || !!error"
                  :data-kind="key"
                  @click="pick({ kind: key })"
                >
                  {{ labels[key] }}
                </button>
              </div>
            </div>
          </template>
          <div v-else class="empty">
            <Icon name="elicit" :size="26" />
            <h3>
              {{ state.answered.length ? tr('这条路径已走完', 'Path complete') : tr('还没有问题', 'No questions yet') }}
            </h3>
            <p v-if="asked">{{ tr('已发送至当前对话', 'Sent to this conversation') }}</p>
          </div>
        </div>
        <footer v-if="!editing">
          <div v-if="previous || row" class="pager" role="group" :aria-label="tr('切换问题', 'Question navigation')">
            <button :disabled="!previous" class="btn previous" @click="show(previous)">
              <Icon name="chevron-left" :size="15" />{{ tr('上一题', 'Back') }}
            </button>
            <button class="btn next" :disabled="!canAdvance" @click="advance">
              {{ tr('下一题', 'Next') }}<Icon name="chevron-right" :size="15" />
            </button>
          </div>
          <button class="btn more" :disabled="blocked || asked || !!error" @click="more">
            <Icon
              :name="saving ? 'loader-circle' : asked ? 'check' : 'plus'"
              :class="{ spin: saving }"
              :size="16"
            /><span class="more-label"
              ><span :class="{ reserve: asked }">{{ tr('补充问题', 'More questions') }}</span
              ><span :class="{ reserve: !asked }">{{ tr('已请求', 'Requested') }}</span></span
            >
          </button>
        </footer>
      </template>
      <div v-else-if="!fileId" class="scroll">
        <form class="create" @submit.prevent="create">
          <input
            class="input"
            v-model="title"
            :placeholder="tr('想探索什么？', 'What to explore?')"
            maxlength="80"
          /><button class="btn sm" :disabled="busy || !title.trim()">
            <Icon name="plus" :size="15" />{{ tr('新建', 'New') }}
          </button>
        </form>
        <div class="heading">
          <small>{{ tr('本会话的探索文件', 'Session files') }}</small><button
            class="btn ghost sm"
            :disabled="busy"
            @click="upload?.click()"
          >
            <Icon name="upload" :size="14" />{{ tr('导入', 'Import') }}</button
          ><input ref="upload" type="file" accept=".json,application/json" hidden @change="load" />
        </div>
        <button class="file" v-for="f in files" :key="f.id" @click="fetchFile(f.id)">
          <Icon name="elicit" :size="17" /><span
            >{{ f.title
            }}<small>{{
              tr(`已答 ${f.answered} 项 · 全树 ${f.total} 题`, `${f.answered} choices · ${f.total} questions in tree`)
            }}</small></span
          ><Icon name="chevron-right" :size="14" />
        </button>
        <p v-if="!files.length && !busy" class="hint">
          {{
            tr(
              '让当前对话用 elicit 预先设计多条路径，也可以在这里新建文件。点选不会调用模型。',
              'Ask this chat to prebuild paths with elicit, or create a file here. Choices never start a model call.',
            )
          }}
        </p>
      </div>
    </template>
  </section>
</template>
<style scoped src="./elicit.css"></style>
