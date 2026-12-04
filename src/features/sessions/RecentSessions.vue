<script setup lang="ts">
import { sessionPackageActions } from './sessionPackages.ts';
import { sessionNaming } from '../../core/state/sessionNaming.ts';
import { computed, defineAsyncComponent, onScopeDispose, ref, watch } from 'vue';
import { conversationsList } from '../../core/api/endpoints.ts';
import { bus } from '../../core/bus.ts';
import { runAttention } from '../../core/state/runAttention.ts';
import { i18n } from '../../core/i18n/index.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { createCachedResource } from '../../core/util/cachedResource.ts';
import SessionListRow, { type RowAction } from './SessionListRow.vue';
import type { ActionTarget } from './SessionListAction.vue';
import Icon from '../../ui/components/Icon.vue';
import { tr } from '../../core/i18n/tr.ts';
import { sessions, sessionTitle, type ListRow } from '../../core/state/sessionsSlice.ts';
const SessionListAction = defineAsyncComponent(() => import('./SessionListAction.vue'));
const PruneDialog = defineAsyncComponent(() => import('./PruneDialog.vue'));
const active = usePageActivity();
// Root-session membership can change on another device. Do not hydrate an old unverified
// folder list from IndexedDB; kept-alive views retain their in-memory rows while refreshing.
const recent = createCachedResource(async (_: void, signal) => {
  const accept = runAttention.read();
  const page = await conversationsList({ limit: 5, order: 'desc', flat: true, scope: 'root' }, { signal });
  return page.items.flatMap((item) => {
    if (item.kind !== 'session' || item.parent_id) return [];
    const { last_run, unseen_completion, ...row } = item;
    if (!signal.aborted) accept(row.id, { last_run, unseen_completion });
    // Keep row chrome separate from live run attention.
    return [row];
  });
});
const rows = computed(() => (recent.data.value ?? []).filter((row) => !sessions.removing.value.has(row.id)));
const action = ref<{ target: ActionTarget; kind: 'rename' | 'tags' | 'delete' }>();
const clearing = ref<{ id: string; name: string }>();
function onRowAction(row: ListRow, kind: RowAction) {
  if (kind === 'archive' || kind === 'export') {
    sessionPackageActions[kind]([row]);
    return;
  }
  if (kind === 'generate-name') {
    void sessionNaming.generate(row.id);
  } else if (kind === 'prune') clearing.value = { id: row.id, name: sessionTitle(row) };
  else if (kind === 'rename' || kind === 'tags' || kind === 'delete') action.value = { target: row, kind };
}
let timer: ReturnType<typeof setTimeout> | undefined;
function refresh() {
  clearTimeout(timer);
  if (active.value) timer = setTimeout(() => recent.load(), 200);
}
const off = [bus.on('list.changed', refresh)];
off.push(
  bus.on('upsert.session', ({ id, body }) => {
    if (body.parent_id && recent.data.value?.some((row) => row.id === id)) {
      recent.cancel();
      recent.data.value = recent.data.value.filter((row) => row.id !== id);
    }
    refresh();
  }),
  bus.on('session.relationship', ({ id, parent_id }) => {
    recent.cancel();
    if (parent_id && recent.data.value) recent.data.value = recent.data.value.filter((row) => row.id !== id);
    refresh();
  }),
  bus.on('tombstone.session', ({ id }) => {
    recent.cancel();
    if (recent.data.value) recent.data.value = recent.data.value.filter((row) => row.id !== id);
    refresh();
  }),
  bus.on('sync.snapshot', () => {
    recent.reset();
    refresh();
  }),
  bus.on('session.lifecycles', ({ ids }) => {
    recent.cancel();
    if (ids && recent.data.value) recent.data.value = recent.data.value.filter((row) => !ids.includes(row.id));
    refresh();
  }),
);
watch(
  active,
  (value) => {
    if (value) void recent.load();
    else {
      recent.cancel();
      clearTimeout(timer);
      action.value = undefined;
      clearing.value = undefined;
    }
  },
  { immediate: true },
);
onScopeDispose(() => {
  recent.cancel();
  clearTimeout(timer);
  off.forEach((stop) => stop());
});
</script>

<template>
  <section class="recent-sessions" :aria-label="tr('最近会话', 'Recent sessions')">
    <header class="recent-head">
      <h2>{{ tr('最近会话', 'Recent sessions') }}</h2>
      <RouterLink to="/sessions/all" class="recent-all"
        >{{ tr('查看全部', 'View all') }}<Icon name="chevron-right"
      /></RouterLink>
    </header>
    <p v-if="recent.error.value" class="load-error" role="alert">
      {{ recent.error.value }} <button class="btn ghost sm" @click="recent.load()">{{ i18n.t('common.retry') }}</button>
    </p>
    <p v-else-if="recent.loading.value && !rows.length" class="hint">{{ tr('正在读取会话…', 'Loading sessions…') }}</p>
    <p v-else-if="!rows.length" class="hint">{{ i18n.t('sessions.empty') }}</p>
    <SessionListRow
      v-for="(row, index) in rows"
      :key="row.id"
      :row="row"
      :index="index"
      :active="false"
      @action="(kind) => onRowAction(row, kind)"
    />
    <SessionListAction
      v-if="action"
      :key="`${action.target.id}:${action.kind}`"
      :target="action.target"
      :kind="action.kind"
      @close="
        action = undefined;
        refresh();
      "
    />
    <PruneDialog
      v-if="clearing"
      :targets="[clearing]"
      :total="rows.length"
      @close="clearing = undefined"
      @pruned="clearing = undefined"
    />
  </section>
</template>

<style scoped>
.recent-sessions {
  margin-top: 28px;
}
/* The heading and the row indicators share one edge with the text in the composer above. */
.recent-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
  padding: 0 4px 0 12px;
}
.recent-head h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  color: var(--fg);
  font: 600 16px/1.5 var(--font);
}
.recent-all {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  min-height: 36px;
  padding: 0 6px 0 8px;
  border-radius: var(--radius);
  color: var(--fg-subtle);
  font-size: 13px;
  text-decoration: none;
}
.recent-all:active {
  background: var(--bg-hover);
}
.recent-all .icon {
  width: 15px;
  height: 15px;
}
.recent-sessions > .hint,
.recent-sessions > .load-error {
  padding-inline: 12px;
}
/* The same gap the full list puts between rows, so the rows carry straight over when it opens. */
.recent-sessions :deep(.sl-item + .sl-item) {
  margin-top: 4px;
}
</style>
