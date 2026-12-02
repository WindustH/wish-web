<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import { computed, inject } from 'vue';
import { taskViewsKey } from './taskViews.ts';
import type { MenuItem } from '../../ui/components/menuTypes.ts';
import { i18n } from '../../core/i18n/index.ts';
import { sidebarViews as choices } from './sidebarViews.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';

const props = defineProps<{ current: 'info' | 'library' | 'tasks' | 'browser' }>();
const emit = defineEmits<{ openChange: [open: boolean]; select: [view: 'info' | 'library' | 'tasks' | 'browser'] }>();
const current = computed(() => choices.value.find((choice) => choice.key === props.current) ?? choices.value[0]);
const views = inject(taskViewsKey, null);
const title = computed(() => (props.current === 'tasks' && views ? views.current.value.title : current.value.label));
const items = computed<MenuItem[]>(() => {
  const panels = choices.value
    .filter((c) => !views || c.key !== 'tasks')
    .map(({ key, label, icon }, i) => ({
      key,
      label,
      icon,
      role: 'menuitemradio' as const,
      checked: key === props.current,
      groupHeading: views && !i ? tr('侧栏', 'Sidebar') : undefined,
    }));
  return views
    ? [
        ...panels,
        ...views.choices.value.map((v, i) => ({
          key: v.key,
          label: v.label,
          icon: v.icon,
          role: 'menuitemradio' as const,
          checked: props.current === 'tasks' && v.key === views.current.value.key,
          separator: !i,
          groupHeading: !i ? i18n.t('tasks.title') : undefined,
        })),
      ]
    : panels;
});
function select(key: string) {
  if (views?.choices.value.some((v) => v.key === key)) {
    views.saved.value.tab = key;
    if (props.current !== 'tasks') emit('select', 'tasks');
    return;
  }
  const choice = choices.value.find((choice) => choice.key === key);
  if (choice && choice.key !== props.current) emit('select', choice.key);
}
</script>

<template>
  <Menu :items="items" align="start" @select="select" @open-change="emit('openChange', $event)">
    <template #trigger>
      <button
        type="button"
        class="btn ghost session-sidebar-title"
        :class="{ 'task-view-title': current.key === 'tasks' }"
        :aria-label="tr(`切换侧栏：${title}`, `Switch sidebar: ${title}`)"
      >
        <Icon v-if="current.key !== 'tasks'" :name="current.icon" />
        <span>{{ title }}</span>
        <Icon name="chevron-down" :size="14" class="sidebar-title-chevron" />
      </button>
    </template>
  </Menu>
</template>

<style scoped>
.session-sidebar-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  max-width: 100%;
  min-height: 32px;
  padding: 4px 6px;
  font: inherit;
  color: inherit;
}
.session-sidebar-title > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-sidebar-title > .icon {
  flex: none;
}
/* Keep the English title readable alongside launch, refresh and the sidebar toggle. */
@container (max-width: 320px) {
  .task-view-title {
    border: 0;
    padding-inline: 0;
    gap: 3px;
    font-size: 13px;
  }
}
.sidebar-title-chevron {
  color: var(--fg-muted);
}
</style>
