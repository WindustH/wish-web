<script setup lang="ts">
import './panelList.css';
import { useDetailTab } from './panelDetail.ts';
import { usePanelWindow } from './usePanelWindow.ts';
import PanelListSearch from './PanelListSearch.vue';
import SelectField from '../../ui/components/SelectField.vue';
import { computed, defineAsyncComponent, ref, onScopeDispose, watch } from 'vue';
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
const deleting = ref<ChildRow>();
const props = defineProps<{ session: string; active?: boolean }>();
const emit = defineEmits<{ opening: [id: string]; preview: [row: ChildRow] }>();
const router = useRouter();
const { page, loading, error } = childLists;
const filter = ref('all');
const query = ref('');
watch(
  () => props.session,
  (id) => {
    filter.value = 'all';
    query.value = '';
    childLists.attach(id);
  },
  { immediate: true },
);
onScopeDispose(childLists.detach);
const now = ref(Date.now());
watch(
  () => props.active !== false && page.value.rows.some((row) => row.running),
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
function tone(kind: ReturnType<typeof glyph>) {
  switch (kind) {
    case 'completed':
      return 'ok';
    case 'failed':
      return 'err';
    case 'working':
    case 'compact':
      return 'running';
    case 'waiting':
    case 'paused':
      return 'warn';
  }
}
const rows = computed(() =>
  page.value.rows.map((row) => ({ row, kind: glyph(row), name: sessionTitle(row), model: modelLabel(row.model) })),
);
const running = computed(() => rows.value.filter(({ row }) => row.running));
const unread = computed(() => rows.value.filter(({ kind }) => kind === 'completed'));
const visible = computed(() => {
  const list = filter.value === 'running' ? running.value : filter.value === 'unread' ? unread.value : rows.value;
  const term = query.value.trim().toLocaleLowerCase();
  return term ? list.filter(({ name, model }) => `${name} ${model}`.toLocaleLowerCase().includes(term)) : list;
});
const openTab = useDetailTab();
const { setScroll, windowRows, measure, space, reset } = usePanelWindow(
  () => visible.value.length,
  (index) => visible.value[index]?.row.id ?? index,
);
const rendered = computed(() =>
  windowRows.value.flatMap((item) => {
    const data = visible.value[item.index];
    return data ? [{ ...data, index: item.index }] : [];
  }),
);
watch([query, filter, () => props.session], reset);
function duration(r: ChildRow) {
  const sec = Math.max(0, Math.floor((now.value - (r.running_since ?? r.updated_at)) / 1000));
  return (r.running_since == null ? '≈' : '') + (sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`);
}
function open(r: ChildRow) {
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
  <section class="subagent-panel panel-list-pane" :aria-label="i18n.t('tasks.subagents')">
    <p v-if="error" role="alert">
      {{ describeError(error).message }}
      <button class="btn sm" @click="childLists.load()">{{ tr('重试', 'Retry') }}</button>
    </p>
    <p v-else-if="!page.rows.length" class="hint">
      {{
        loading ? tr('正在读取子代理…', 'Loading subagents…') : tr('此会话暂无子代理', 'No subagents in this session')
      }}
    </p>
    <div v-if="rows.length" class="panel-list-toolbar">
      <SelectField
        v-model="filter"
        segmented="always"
        :aria-label="tr('子代理状态筛选', 'Filter subagents by status')"
        :options="[
          {
            value: 'all',
            label:
              page.next == null
                ? tr(`全部 ${rows.length}`, `All ${rows.length}`)
                : tr(`已加载 ${rows.length}`, `Loaded ${rows.length}`),
          },
          { value: 'running', label: tr(`运行中 ${running.length}`, `Running ${running.length}`) },
          { value: 'unread', label: tr(`未查看 ${unread.length}`, `Unread ${unread.length}`) },
        ]"
      />
      <PanelListSearch
        v-if="rows.length >= 6 || query"
        v-model="query"
        :label="tr('筛选子代理', 'Filter subagents')"
        :placeholder="
          page.next == null ? tr('筛选名称或模型…', 'Filter name or model…') : tr('筛选已加载项…', 'Filter loaded…')
        "
      />
      <button
        type="button"
        class="btn ghost icon-only"
        :disabled="loading"
        :aria-label="tr('刷新', 'Refresh')"
        :title="tr('刷新', 'Refresh')"
        @click="childLists.load()"
      >
        <Icon name="refresh-cw" :size="15" :class="{ spin: loading }" />
      </button>
    </div>
    <div v-if="rows.length || page.next != null" class="panel-list-frame">
      <ul :ref="setScroll" class="panel-list-scroll">
        <li v-if="visible.length" aria-hidden="true" :style="{ height: space.paddingTop }" />
        <li v-if="!visible.length" class="subagent-empty">
          {{
            page.next == null
              ? tr('没有匹配的子代理', 'No matching subagents')
              : tr('已加载的子代理中没有匹配项', 'No matches in loaded subagents')
          }}
        </li>
        <li
          v-for="{ row: r, kind, name, model, index } in rendered"
          :data-index="index"
          :ref="measure"
          :key="r.id"
          :data-child-id="r.id"
          class="panel-list-row"
        >
          <button
            class="subagent-open panel-list-open"
            @mousedown.middle.prevent
            @auxclick="openTab($event, { panel: 'subagents', childId: r.id, title: name })"
            @click="emit('preview', r)"
          >
            <span class="panel-list-mark" :data-tone="tone(kind)"><WorkGlyph :kind="kind" :size="16" /></span>
            <span class="panel-list-main">
              <span class="panel-list-head"
                ><strong :title="name">{{ name }}</strong></span
              >
              <span class="panel-list-meta">
                <span class="subagent-status" :data-tone="tone(kind)">{{
                  sessionStatusLabel(kind, kind === 'completed')
                }}</span>
                <span v-if="model" class="panel-list-chip">{{ model }}</span>
                <span>{{ r.running ? duration(r) : relTime(r.updated_at, i18n.t) }}</span>
              </span>
            </span>
          </button>
          <div class="panel-list-actions">
            <button
              v-if="r.running"
              class="btn ghost icon-only"
              :disabled="pending.has(r.id)"
              :aria-label="tr('停止', 'Stop') + ' · ' + name"
              @click="stop(r)"
            >
              <Icon name="square" />
            </button>
            <Menu
              :label="tr('子代理操作', 'Subagent actions') + ' · ' + name"
              :items="[
                { key: 'open', icon: 'arrow-up-right', label: tr('进入会话', 'Open conversation') },
                ...(!r.running
                  ? [
                      {
                        key: 'archive',
                        icon: 'archive',
                        label: r.children?.total ? groupLabel() : tr('归档', 'Archive'),
                      },
                    ]
                  : []),
                { key: 'delete', icon: 'trash-2', danger: true, label: tr('删除', 'Delete') },
              ]"
              @select="(key) => (key === 'open' ? open(r) : key === 'delete' ? (deleting = r) : confirmArchive([r]))"
              ><Icon name="ellipsis-vertical"
            /></Menu>
            <Icon class="panel-list-chevron" name="chevron-right" :size="14" aria-hidden="true" />
          </div>
        </li>
        <li v-if="visible.length" aria-hidden="true" :style="{ height: space.paddingBottom }" />
        <li v-if="page.next != null" class="subagent-more">
          <button class="btn sm ghost" :disabled="loading" @click="childLists.load(true)">
            {{ tr('加载更多', 'Load more') }}
          </button>
        </li>
      </ul>
    </div>
    <SessionListAction
      v-if="deleting"
      :key="deleting.id"
      :target="{ ...deleting, kind: 'session' }"
      kind="delete"
      @close="deleting = undefined"
    />
  </section>
</template>
<style scoped>
.panel-list-head strong {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.panel-list-chip {
  max-width: 100%;
  text-overflow: ellipsis;
  overflow: hidden;
}
.subagent-status {
  color: var(--fg-muted);
}
.subagent-status[data-tone='running'] {
  color: var(--accent);
}
.subagent-status[data-tone='err'] {
  color: var(--err);
}
.subagent-status[data-tone='warn'] {
  color: var(--warn);
}
.subagent-empty,
.subagent-more {
  padding: 12px;
  text-align: center;
  font-size: 13px;
  color: var(--fg-muted);
}
</style>
