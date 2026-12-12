<script setup lang="ts">
import { sessionNaming } from '../../core/state/sessionNaming.ts';
import WorkGlyph from './WorkGlyph.vue';
import { runAttention } from '../../core/state/runAttention.ts';
import { awaitsAnswer } from '../../core/questionWatch.ts';
import { sessionStatusGlyph, sessionStatusLabel } from './sessionWorkStatus.ts';
import FadeText from '../../ui/components/FadeText.vue';
import Hint from '../../ui/components/Hint.vue';
import { computed } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { relTime } from '../../core/util/fmt.ts';
import { useMedia } from '../../ui/composables/useMedia.ts';
import { canArrangeRow, sessionTitle, type SessionRow } from '../../core/state/sessionsSlice.ts';
export type RowAction =
  'generate-name' | 'rename' | 'tags' | 'prune' | 'archive' | 'export' | 'select' | 'pin' | 'unpin' | 'move' | 'delete';
// A list that can choose several (`selectable`) offers it in a row's menu; while it is choosing,
// every row is a box to tick instead of a link, and has no menu. A list arranged in folders
// (`arranged`) lets a row be pinned and moved; where no heading says a row is pinned, as among
// search results, a pin marks it (`pinMark`). A group can only be renamed, pinned, moved or deleted.
const props = defineProps<{
  row: SessionRow;
  active: boolean;
  index: number;
  arranged?: boolean;
  pinMark?: boolean;
  selectable?: boolean;
  selecting?: boolean;
  chosen?: boolean;
}>();
const emit = defineEmits<{ action: [kind: RowAction]; toggle: []; activate: [event: MouseEvent] }>();
const name = computed(() => sessionTitle(props.row));
const naming = computed(() => sessionNaming.pending.value.has(props.row.id));
const lastRun = computed(() => runAttention.status(props.row.id).last_run);
const statusGlyph = computed(() =>
  sessionStatusGlyph({
    phase: props.row.phase,
    waiting: awaitsAnswer(props.row),
    outcome: lastRun.value?.outcome,
    unseenCompletion: runAttention.unread(props.row.id),
  }),
);
const unread = computed(() => statusGlyph.value === 'completed' && runAttention.unread(props.row.id));
const statusLabel = computed(() =>
  naming.value
    ? tr('正在生成会话名称', 'Generating session title')
    : sessionStatusLabel(statusGlyph.value, unread.value),
);
const tags = computed<string[]>(() =>
  props.row.kind === 'session' && Array.isArray(props.row.metadata?.tags) ? props.row.metadata.tags : [],
);
// The menu opens with a right click, or a long press on a touch screen. Only with a mouse is there
// also a button, shown on hover.
const withButton = useMedia('(min-width: 900px), (pointer: coarse)');
const arrange = computed(() => props.arranged && canArrangeRow(props.row));
const parentName = computed(() => props.row.parent_name || props.row.parent_id?.slice(0, 8));
const actions = computed<MenuItem[]>(() => [
  ...(arrange.value
    ? [
        props.row.pinned
          ? { key: 'unpin', icon: 'pin', label: tr('取消置顶', 'Unpin') }
          : { key: 'pin', icon: 'pin', label: tr('置顶', 'Pin') },
        { key: 'move', icon: 'folder', label: tr('移动到…', 'Move to…') },
      ]
    : []),
  { key: 'rename', icon: 'pencil', label: i18n.t('manage.rename') },
  { key: 'tags', icon: 'tag', label: i18n.t('sessions.editTags') },
  ...(props.selectable ? [{ key: 'select', icon: 'check-square', label: tr('多选', 'Select several') }] : []),
  {
    key: 'more',
    icon: 'ellipsis',
    label: tr('更多操作', 'More actions'),
    children: [
      { key: 'generate-name', icon: 'sparkles', label: tr('自动重命名', 'Auto rename') },
      { key: 'export', icon: 'download', label: tr('导出会话', 'Export session') },
      {
        key: 'archive',
        icon: 'archive',
        label: props.row.children?.total ? tr('归档整组…', 'Archive group…') : tr('归档会话…', 'Archive session…'),
      },
      { key: 'prune', icon: 'eraser', label: tr('清理历史', 'Clear history'), separator: true },
    ],
  },
  { key: 'delete', icon: 'trash-2', label: i18n.t('sessions.delete'), danger: true, separator: true },
]);
function activate(event: MouseEvent) {
  if (props.selectable && event.target instanceof Element && event.target.closest('.sl-row')) emit('activate', event);
}
const act = (key: string) => emit('action', key as RowAction);
const link = computed(() => (props.selecting ? 'button' : 'RouterLink'));
const linkAttrs = computed(() =>
  props.selecting
    ? { type: 'button', 'aria-pressed': !!props.chosen }
    : // In a list arranged in folders the whole row is dragged, not its link.
      {
        to: `/s/${props.row.id}`,
        'aria-current': props.active ? 'page' : undefined,
        draggable: props.arranged ? 'false' : undefined,
      },
);
</script>
<template>
  <Menu context :disabled="selecting" :items="actions" @select="act">
    <div
      class="sl-item"
      :class="{ active: active && !selecting, chosen }"
      :data-session-id="row.id"
      :data-parent-session-id="row.parent_id || undefined"
      @click.capture="activate"
    >
      <Hint :text="`${name} · ${statusLabel} · ${relTime(row.updated_at, i18n.t)}`"
        ><component
          :is="link"
          v-bind="linkAttrs"
          class="sl-row"
          :data-testid="`sl-row-${index}`"
          @click="selecting && !$event.defaultPrevented && emit('toggle')"
        >
          <span v-if="selecting" class="sl-check" aria-hidden="true"><Icon v-if="chosen" name="check" /></span>
          <span v-else class="sl-status" role="img" :aria-label="statusLabel">
            <WorkGlyph :kind="naming ? 'working' : statusGlyph" :size="18" />
          </span>
          <span class="sl-main">
            <FadeText class="sl-name" :text="name" />
            <span
              v-if="parentName"
              class="sl-tag"
              :title="tr(`父会话：${parentName}`, `Parent session: ${parentName}`)"
            >
              {{ tr('子代理', 'Subagent') }} · {{ parentName }}
            </span>
            <Icon
              v-if="pinMark && arrange && row.pinned"
              name="pin"
              class="sl-pin"
              :aria-label="tr('已置顶', 'Pinned')"
            />
            <span v-for="tag in tags" :key="tag" class="sl-tag">{{ tag }}</span>
          </span>
        </component></Hint
      >
      <Menu v-if="withButton && !selecting" :items="actions" @select="act">
        <template #trigger
          ><button type="button" class="sl-menu-trigger" :aria-label="`${i18n.t('manage.title')} · ${name}`">
            <Icon name="ellipsis-vertical" /></button
        ></template>
      </Menu>
    </div>
  </Menu>
</template>
