<script setup lang="ts">
import { computed, defineAsyncComponent, ref, onScopeDispose, watch } from 'vue';
import { useRouter } from 'vue-router';
import { childLists, childRead, type ChildRow } from '../../core/state/subagents.ts';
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
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
const SessionListAction = defineAsyncComponent(() => import('./SessionListAction.vue'));
const deleting = ref<ChildRow>();
const props = defineProps<{ session: string }>();
const emit = defineEmits<{ opening: [id: string] }>();
const router = useRouter();
const { page, loading, error } = childLists;
watch(
  () => props.session,
  (id) => childLists.attach(id),
  { immediate: true },
);
onScopeDispose(childLists.detach);
const unread = computed(() => {
  void childRead.revision.value;
  return new Set(childRead.read(props.session));
});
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
watch(
  () => page.value.rows,
  (rows) => {
    for (const r of rows) if (r.state === 'running') childRead.observe(r, false);
  },
  { immediate: true },
);
function status(r: ChildRow) {
  switch (r.state) {
    case 'running':
      return tr('运行中', 'Running');
    case 'failed':
      return tr('失败', 'Failed');
    case 'question':
      return tr('等待回答', 'Awaiting answer');
    default:
      return i18n.t(`phase.${r.state}`);
  }
}
function duration(r: ChildRow) {
  const sec = Math.max(0, Math.floor((now.value - (r.running_since ?? r.updated_at)) / 1000));
  return (r.running_since == null ? '≈' : '') + (sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${sec % 60}s`);
}
function open(r: ChildRow) {
  childRead.seen(props.session, r.id);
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
        <button class="subagent-open" @click="open(r)">
          <WorkGlyph
            :kind="
              r.state === 'question'
                ? 'question'
                : r.state === 'failed'
                  ? 'failed'
                  : r.running
                    ? 'working'
                    : r.state === 'suspended'
                      ? 'stopped'
                      : 'idle'
            "
          /><span
            ><strong>{{ sessionTitle(r) }} <i v-if="unread.has(r.id)" :aria-label="tr('未读', 'Unread')">●</i></strong
            ><small
              >{{ modelLabel(r.model) }} · {{ status(r) }} ·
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
            ...(!r.running
              ? [{ key: 'archive', icon: 'archive', label: r.children?.total ? groupLabel() : tr('归档', 'Archive') }]
              : []),
            { key: 'delete', icon: 'trash-2', danger: true, label: i18n.t('manage.delete') },
          ]"
          @select="(key) => (key === 'delete' ? (deleting = r) : confirmArchive([r]))"
          ><Icon name="ellipsis-vertical"
        /></Menu>
      </li>
    </ul>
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
i {
  font-size: 10px;
  color: var(--accent);
}
</style>
