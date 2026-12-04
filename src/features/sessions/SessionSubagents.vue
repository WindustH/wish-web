<script setup lang="ts">
import { defineAsyncComponent, ref, onScopeDispose, watch } from 'vue';
import { useRouter } from 'vue-router';
import { childLists, type ChildRow } from '../../core/state/subagents.ts';
import { sessionTitle } from '../../core/state/sessionsSlice.ts';
import { sessionInterrupt } from '../../core/api/endpoints.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { i18n } from '../../core/i18n/index.ts';
import { relTime } from '../../core/util/fmt.ts';
import { confirmArchive, groupLabel } from './sessionPackages.ts';
import { modelLabel } from '../../domain/providers/modelLabel.ts';
import { toast } from '../../ui/toast.ts';
import WorkGlyph from './WorkGlyph.vue';
import { runAttention } from '../../core/state/runAttention.ts';
import { sessionStatusGlyph, sessionStatusLabel } from './sessionWorkStatus.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
const SessionListAction = defineAsyncComponent(() => import('./SessionListAction.vue'));
const SessionTranscriptPreview = defineAsyncComponent(() => import('./SessionTranscriptPreview.vue'));
const preview = ref<ChildRow>();
const deleting = ref<ChildRow>();
const props = defineProps<{ session: string }>();
const emit = defineEmits<{ opening: [id: string] }>();
const router = useRouter();
const { page, loading, error } = childLists;
watch(
  () => props.session,
  (id) => {
    preview.value = undefined;
    childLists.attach(id);
  },
  { immediate: true },
);
onScopeDispose(childLists.detach);
const now = ref(Date.now());
watch(
  () => page.value.rows.some((row) => row.running),
  (running, _, cleanup) => {
    if (running) {
      now.value = Date.now();
      const timer = setInterval(() => (now.value = Date.now()), 1000);
      cleanup(() => clearInterval(timer));
    }
  },
  { immediate: true },
);
function glyph(row: ChildRow) {
  return sessionStatusGlyph({
    phase: row.phase,
    unseenCompletion: runAttention.unread(row.id),
    waiting: row.state === 'question',
    outcome: runAttention.status(row.id).last_run?.outcome ?? (row.state === 'failed' ? 'failed' : undefined),
  });
}
function unread(row: ChildRow) {
  return glyph(row) === 'completed' && runAttention.unread(row.id);
}
function duration(r: ChildRow) {
  const sec = Math.max(0, Math.floor((now.value - (r.running_since ?? r.updated_at)) / 1000));
  return (r.running_since == null ? '≈' : '') + (sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`);
}
function open(r: ChildRow) {
  preview.value = undefined;
  emit('opening', r.id);
  void router.push({ name: 'chat', params: { id: r.id } });
}
const pending = ref(new Set<string>());
async function stop(r: ChildRow) {
  if (pending.value.has(r.id)) return;
  pending.value.add(r.id);
  try {
    await sessionInterrupt(r.id);
  } catch (e) {
    toast(describeError(e).message, { tone: 'error' });
  } finally {
    pending.value.delete(r.id);
  }
}
</script>
<template>
  <section class="subagent-panel" :aria-label="i18n.t('tasks.subagents')">
    <p v-if="error" role="alert">
      {{ describeError(error).message }}
      <button class="btn sm" @click="childLists.load()">{{ tr('重试', 'Retry') }}</button>
    </p>
    <p v-else-if="!page.rows.length" class="hint">
      {{
        loading ? tr('正在读取子代理…', 'Loading subagents…') : tr('此会话暂无子代理', 'No subagents in this session')
      }}
    </p>
    <ul>
      <li v-for="r in page.rows" :key="r.id" :data-child-id="r.id">
        <button class="subagent-open" aria-haspopup="dialog" @click="preview = r">
          <WorkGlyph :kind="glyph(r)" />
          <span
            ><strong>{{ sessionTitle(r) }}</strong
            ><small>
              {{ modelLabel(r.model) }} · {{ sessionStatusLabel(glyph(r), unread(r)) }} ·
              {{ r.running ? duration(r) : relTime(r.updated_at, i18n.t) }}</small
            ></span
          >
        </button>
        <button
          v-if="r.running"
          class="btn ghost icon-only"
          :disabled="pending.has(r.id)"
          :aria-label="tr('停止', 'Stop') + ' · ' + sessionTitle(r)"
          @click="stop(r)"
        >
          <Icon name="square" />
        </button>
        <Menu
          :label="tr('子代理操作', 'Subagent actions') + ' · ' + sessionTitle(r)"
          :items="[
            { key: 'open', icon: 'arrow-up-right', label: tr('进入会话', 'Open conversation') },
            ...(!r.running
              ? [{ key: 'archive', icon: 'archive', label: r.children?.total ? groupLabel() : tr('归档', 'Archive') }]
              : []),
            { key: 'delete', icon: 'trash-2', danger: true, label: tr('删除', 'Delete') },
          ]"
          @select="(key) => (key === 'open' ? open(r) : key === 'delete' ? (deleting = r) : confirmArchive([r]))"
          ><Icon name="ellipsis-vertical"
        /></Menu>
      </li>
    </ul>
    <SessionTranscriptPreview
      v-if="preview"
      :key="preview.id"
      :session="preview.id"
      :title="sessionTitle(preview)"
      @close="preview = undefined"
    />
    <SessionListAction
      v-if="deleting"
      :key="deleting.id"
      :target="{ ...deleting, kind: 'session' }"
      kind="delete"
      @close="deleting = undefined"
    />
    <button v-if="page.next != null" class="btn" :disabled="loading" @click="childLists.load(true)">
      {{ tr('加载更多', 'Load more') }}
    </button>
  </section>
</template>
<style scoped>
.subagent-panel {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 8px 12px 16px;
}
ul {
  padding: 0;
  list-style: none;
  margin: 6px 0;
}
li,
.subagent-open {
  display: flex;
  align-items: center;
  gap: 8px;
}
li + li {
  border-top: 1px solid var(--line);
}
.subagent-open {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  padding: 8px 4px;
  color: inherit;
  text-align: start;
  border: 0;
  background: transparent;
  cursor: pointer;
}
.subagent-open span {
  min-width: 0;
}
strong,
small {
  display: block;
  overflow-wrap: anywhere;
}
small {
  color: var(--fg-muted);
}
</style>
