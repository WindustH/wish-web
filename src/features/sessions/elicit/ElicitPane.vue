<script setup lang="ts">
import { computed, ref, watch, nextTick } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
import Icon from '../../../ui/components/Icon.vue';
import { saveBlob } from '../../../ui/download.ts';
import { toast } from '../../../ui/toast.ts';
import { choiceLog, sameAnswer, tree, type Answer, type Row } from './tree.ts';
import { useElicit } from './useElicit.ts';
const props = defineProps<{ session: string; enabled?: boolean; active: boolean; fileId?: string }>();
const emit = defineEmits<{ settings: []; documentTitle: [title: string] }>();
const { files, doc, busy, saving, blocked, error, conflict, fetchFile, choose, mutate, retry, reload, more, asked } =
  useElicit(props);
watch(
  () => doc.value?.title,
  (title) => {
    if (title && props.fileId) emit('documentTitle', title);
  },
);
const title = ref(''),
  upload = ref<HTMLInputElement>(),
  body = ref<HTMLElement>();
const tabs = computed(
  () =>
    [
      { key: 'ask', name: tr('探索', 'Explore') },
      { key: 'tree', name: tr('分支', 'Tree') },
      { key: 'log', name: tr('判断记录', 'Choices') },
    ] as const,
);
const mode = ref<'ask' | 'tree' | 'log' | 'history'>('ask');
const activeTab = computed(() => (mode.value === 'history' ? 'log' : mode.value));
const logEntries = computed(() => (doc.value ? choiceLog(doc.value) : []));
const restoreTarget = ref<number>();
const labels = computed(() => ({
  uncertain: tr('不确定', 'Not sure'),
  indifferent: tr('无所谓', 'No preference'),
  none_of_these: tr('都不像', 'None fit'),
  custom: tr('补充', 'Other'),
}));
const specials = ['uncertain', 'indifferent', 'none_of_these'] as const;
const label = (key: string) =>
  Object.hasOwn(labels.value, key) ? labels.value[key as keyof typeof labels.value] : key;
const answerText = (a: Answer) => a.selected ?? (a.kind === 'custom' ? a.note : label(a.kind));
function loggedAnswer(a: Answer) {
  return a.note && a.kind !== 'custom' ? `${answerText(a)} · ${a.note}` : answerText(a);
}
const state = computed(() => (doc.value ? tree(doc.value) : null));
const focusId = ref(''),
  editing = ref(false),
  draftQ = ref(''),
  draftA = ref('');
const search = ref(''),
  filter = ref(''),
  folds = ref(new Map<string, boolean>());
// Keep the chosen path on one axis. Expanding a fork only reveals the
// alternatives, never hides the next selected question.
const expanded = (r: Row) => folds.value.get(r.node.id) ?? (r.active && !r.answer);
const alternatives = (r: Row) => r.children.filter((c) => !c.active).length;
function toggle(r: Row) {
  folds.value.set(r.node.id, !expanded(r));
}
const row = computed(() => {
  const chosen = state.value?.byId.get(focusId.value);
  return chosen?.active ? chosen : state.value?.next;
});
const current = computed(() => row.value?.node);
const previous = computed(() => {
  const s = state.value;
  if (!s || !doc.value) return;
  for (let i = doc.value.history.length - 1; i >= 0; i--) {
    const step = doc.value.history[i]!;
    for (const choice of step.decisions) {
      const r = s.byId.get(choice.id);
      if (r?.active && r.answer && r !== row.value) return r;
    }
  }
  return undefined;
});
const displayed = computed(() => {
  const rows = state.value?.rows ?? [];
  if (mode.value === 'tree') {
    const stack = rows.filter((r) => !r.parent).reverse();
    const visible: Row[] = [];
    while (stack.length) {
      const r = stack.pop()!;
      visible.push(r);
      // A preview belongs directly under the fork whose control opened it.
      for (let i = r.children.length - 1; i >= 0; i--) {
        const child = r.children[i]!;
        if (child.active) stack.push(child);
      }
      if (expanded(r))
        for (let i = r.children.length - 1; i >= 0; i--) {
          const child = r.children[i]!;
          if (!child.active) stack.push(child);
        }
    }
    return visible;
  }
  const query = search.value.trim().toLowerCase();
  return rows.filter(
    (r) =>
      r.active &&
      r.answer &&
      (!filter.value || r.answer.kind === filter.value) &&
      (!query ||
        [r.node.topic, r.node.question, r.answer.question, r.answer.note, answerText(r.answer)]
          .join(' ')
          .toLowerCase()
          .includes(query)),
  );
});
const context = computed(() => {
  const trail: Row[] = [];
  for (let r = row.value?.parent; r; r = r.parent) trail.unshift(r);
  return trail;
});
const pane = ref<HTMLElement>();
function toTop() {
  void nextTick(() => {
    if (body.value) body.value.scrollTop = 0;
  });
}
function show(r?: Row) {
  mode.value = 'ask';
  focusId.value = r?.node.id ?? '';
  editing.value = false;
  toTop();
  pane.value?.focus({ preventScroll: true });
}
function switchTab(tab: typeof mode.value) {
  mode.value = tab;
  restoreTarget.value = undefined;
  editing.value = false;
  focusId.value = '';
  toTop();
}
watch(
  () => doc.value?.id,
  () => {
    switchTab('ask');
    search.value = '';
    filter.value = '';
    folds.value.clear();
  },
);
// Only preview subtrees indent. Bound their depth to preserve the text column
// on a narrow phone, even when a file contains thousands of nested nodes.
const levels = computed(() => {
  const depth = new Map<string, number>();
  if (mode.value === 'tree')
    for (const r of displayed.value) {
      depth.set(r.node.id, r.active ? 0 : Math.min(5, 1 + (depth.get(r.node.parent!) ?? 0)));
    }
  return depth;
});
function decide(a: Answer | null) {
  if (!current.value || busy.value || error.value) return;
  const id = current.value.id;
  const oldCount = state.value?.answered.length ?? 0;
  const old = row.value?.answer;
  folds.value.delete(id);
  if (!sameAnswer(old, a)) choose({ id, answer: a });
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
  if (old && a && after.next === undefined) mode.value = 'log';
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
  const choice: Answer =
    sameQuestion && a && a.kind !== 'custom'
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
    mode.value !== 'ask' ||
    !current.value ||
    e.target instanceof HTMLInputElement ||
    e.target instanceof HTMLTextAreaElement
  )
    return;
  const opt = current.value.options[Number(e.key) - 1];
  if (opt && /^[1-8]$/.test(e.key)) pick({ kind: 'preference', selected: opt });
  else if (e.key === '0') pick({ kind: 'uncertain' });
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
async function restore(at: number) {
  if (!doc.value) return;
  const d = await mutate({ action: 'restore', id: doc.value.id, revision: doc.value.revision, at });
  if (d) {
    folds.value.clear();
    switchTab('log');
  }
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
        <span>{{ error }}</span><button v-if="conflict" class="btn sm" @click="reload">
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
          <button class="btn ghost icon-only sm" :aria-label="tr('导出文件', 'Export file')" @click="download">
            <Icon name="download" :size="16" />
          </button>
        </div>
        <nav>
          <button
            v-for="t in tabs"
            :key="t.key"
            :class="{ selected: activeTab === t.key }"
            :aria-pressed="activeTab === t.key"
            @click="switchTab(t.key)"
          >
            {{ t.name
            }}<span v-if="t.key === 'log' && state.answered.length" class="count">{{ state.answered.length }}</span>
          </button>
          <button
            v-if="fileId && conflict"
            class="btn ghost icon-only sm"
            :aria-label="tr('导出本地选择', 'Export local choices')"
            @click="download"
          >
            <Icon name="download" :size="16" />
          </button>
          <Icon v-else-if="saving" class="spin" name="loader-circle" :size="13" />
        </nav>
        <div ref="body" class="scroll" :class="mode">
          <template v-if="mode === 'ask'">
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
                <div v-if="context.length || current.topic" class="trail">
                  <button v-for="r in context" :key="r.node.id" :title="r.node.question" @click="show(r)">
                    <span>{{ answerText(r.answer!) }}</span><Icon name="chevron-right" :size="12" />
                  </button>
                  <span v-if="current.topic">{{ current.topic }}</span>
                </div>
                <div class="prompt">
                  <h3 aria-live="polite">{{ row.answer?.question ?? current.question }}</h3>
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
                <div class="options">
                  <button
                    v-for="(opt, i) in current.options"
                    :key="i"
                    class="option"
                    :aria-pressed="row.answer?.selected === opt"
                    :disabled="busy || !!error"
                    @click="pick({ kind: 'preference', selected: opt })"
                  >
                    <kbd>{{ i + 1 }}</kbd><span>{{ opt }}</span
                    ><Icon :name="row.answer?.selected === opt ? 'check' : 'chevron-right'" :size="15" />
                  </button>
                </div>
                <div class="specials">
                  <button
                    v-for="key in specials"
                    :key="key"
                    :aria-pressed="row.answer?.kind === key"
                    :disabled="busy || !!error"
                    :data-kind="key"
                    @click="pick({ kind: key })"
                  >
                    {{ label(key) }}
                  </button>
                </div>
              </div>
            </template>
            <div v-else class="empty">
              <Icon name="elicit" :size="26" />
              <h3>
                {{
                  state.answered.length ? tr('这条路径已走完', 'Path complete') : tr('还没有问题', 'No questions yet')
                }}
              </h3>
              <p v-if="asked">{{ tr('已发送至当前对话', 'Sent to this conversation') }}</p>
            </div>
          </template>
          <template v-else-if="mode === 'tree' || mode === 'log'">
            <div v-if="mode === 'log'" class="filters">
              <input
                type="search"
                class="input"
                v-model="search"
                :placeholder="tr('搜索问题和回答', 'Search choices')"
              /><select class="input" v-model="filter" :aria-label="tr('筛选', 'Filter')">
                <option value="">{{ tr('全部', 'All') }}</option>
                <option v-for="key in specials" :key="key" :value="key">{{ label(key) }}</option>
              </select>
              <button class="btn ghost sm show-history" @click="switchTab('history')">
                <Icon name="history-search" :size="14" />{{ tr('变更日志', 'Changes') }}
              </button>
            </div>
            <div
              v-for="(r, index) in displayed"
              :key="r.node.id"
              class="decision"
              :class="{
                branch: mode === 'tree',
                dormant: !r.active,
                root: mode === 'tree' && !r.parent,
                end: mode === 'tree' && !displayed[index + 1]?.parent,
                current: mode === 'tree' && r === state.next,
              }"
              :style="mode === 'tree' ? { '--level': levels.get(r.node.id) } : undefined"
            >
              <span v-if="mode === 'tree' && r.active" class="station" :class="{ done: r.answer }" aria-hidden="true"
                ><Icon v-if="r.answer" name="check" :size="12"
              /></span>
              <button
                class="record"
                :disabled="!r.active && !r.children.length"
                @click="r.active ? show(r) : toggle(r)"
              >
                <small v-if="!r.active && r.node.when" class="condition">{{ label(r.node.when) }}</small>
                <span>{{ r.answer?.question ?? r.node.question }}</span>
                <b v-if="r.answer"><Icon v-if="mode === 'log'" name="check" :size="13" />{{ answerText(r.answer) }}</b>
                <small v-if="r.answer?.note && r.answer.kind !== 'custom'">{{ r.answer.note }}</small>
              </button>
              <button
                v-if="mode === 'tree' && alternatives(r)"
                class="btn ghost sm fold"
                :aria-expanded="expanded(r)"
                :aria-label="tr('其他分支', 'Other branches')"
                :title="tr('其他分支', 'Other branches')"
                @click="toggle(r)"
              >
                <Icon name="elicit" :size="14" />{{ alternatives(r)
                }}<Icon :name="expanded(r) ? 'chevron-up' : 'chevron-down'" :size="12" />
              </button>
              <button
                v-else-if="mode === 'log'"
                class="btn ghost icon-only sm"
                :aria-label="tr('编辑问题与回答', 'Edit question and answer')"
                @click="edit(r)"
              >
                <Icon name="pencil" :size="14" />
              </button>
            </div>
            <p v-if="!displayed.length" class="hint">{{ tr('暂无记录', 'No records') }}</p>
          </template>
          <template v-else>
            <button class="btn ghost sm back-log" @click="switchTab('log')">
              <Icon name="chevron-left" :size="14" />{{ tr('变更日志', 'Changes') }}
            </button>
            <p v-if="!logEntries.length" class="hint">{{ tr('暂无变更', 'No changes') }}</p>
            <div class="event" v-for="(entry, index) in logEntries" :key="entry.revision">
              <button
                class="record"
                :disabled="index === 0"
                :aria-expanded="restoreTarget === entry.revision"
                @click="restoreTarget = restoreTarget === entry.revision ? undefined : entry.revision"
              >
                <span class="event-content">
                  <span class="change" v-for="(d, i) in entry.changes" :key="i">
                    <small v-if="d.before?.question !== d.answer?.question && (d.before || d.answer?.question)"
                      ><del>{{ d.before?.question ?? state.byId.get(d.id)?.node.question }}</del></small
                    >
                    <span>{{ d.answer?.question ?? state.byId.get(d.id)?.node.question }}</span>
                    <span class="answer-change">
                      <template v-if="d.before"
                        ><span class="before">{{ loggedAnswer(d.before) }}</span> → </template
                      >{{ d.answer ? loggedAnswer(d.answer) : tr('已清除', 'Cleared') }}
                    </span>
                  </span>
                </span>
                <Icon
                  v-if="index"
                  :name="restoreTarget === entry.revision ? 'chevron-up' : 'chevron-down'"
                  :size="14"
                />
              </button>
              <div v-if="index && restoreTarget === entry.revision" class="actions">
                <button class="btn sm" :disabled="blocked" @click="restore(entry.revision)">
                  <Icon name="undo" :size="14" />{{ tr('将所有判断恢复到此时', 'Restore all choices to this point') }}
                </button>
              </div>
            </div>
          </template>
          <footer v-if="!editing && (mode === 'ask' || mode === 'tree')">
            <button v-if="mode === 'ask' && previous" class="btn sm ghost" @click="show(previous)">
              <Icon name="chevron-left" :size="15" />{{ tr('上一题', 'Back') }}
            </button>
            <button class="btn sm ghost more" :disabled="blocked || asked || !!error" @click="more">
              <Icon :name="asked ? 'check' : 'plus'" :size="14" />{{
                asked ? tr('已请求', 'Requested') : tr('补充问题', 'More questions')
              }}
            </button>
          </footer>
        </div>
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
