<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import Hint from '../../ui/components/Hint.vue';
import Icon from '../../ui/components/Icon.vue';

defineProps<{ count: number; total: number; subagents?: boolean; partial?: boolean; canMove?: boolean }>();
const emit = defineEmits<{ cancel: []; toggleAll: []; export: []; move: []; prune: []; archive: []; delete: [] }>();
</script>
<template>
  <div class="sl-select-bar" :class="{ subagents }" role="toolbar" :aria-label="tr('已选的会话', 'Chosen sessions')">
    <div class="sl-select-head">
      <Hint :text="tr('退出多选', 'Stop selecting')"
        ><button
          type="button"
          class="btn ghost icon-only"
          :aria-label="tr('退出多选', 'Stop selecting')"
          @click="emit('cancel')"
        >
          <Icon name="x" /></button
      ></Hint>
      <span class="sl-chosen"
        ><span class="sl-chosen-full">{{
          subagents
            ? tr(`已选 ${count} 个子代理`, `${count} subagents chosen`)
            : tr(`已选 ${count} 个会话`, `${count} sessions chosen`)
        }}</span
        ><span class="sl-chosen-short">{{ tr(`已选 ${count} 个`, `${count} chosen`) }}</span></span
      >
      <button
        class="btn ghost icon-only"
        :aria-label="tr('导出所选会话', 'Export selected sessions')"
        :data-hint="tr('导出所选会话', 'Export selected sessions')"
        :disabled="!count"
        @click="emit('export')"
      >
        <Icon name="download" />
      </button>
      <button type="button" class="btn ghost" :disabled="!total" @click="emit('toggleAll')">
        {{
          total && count === total
            ? tr('取消全选', 'Clear all')
            : partial
              ? tr('选中已加载', 'All loaded')
              : tr('全选', 'Choose all')
        }}
      </button>
    </div>
    <div class="sl-select-actions">
      <Hint v-if="!subagents" :text="tr('移动到…', 'Move to…')"
        ><button
          type="button"
          class="btn"
          :aria-label="tr('移动到…', 'Move to…')"
          :disabled="!canMove"
          @click="emit('move')"
        >
          <Icon name="folder" /><span class="sl-action-label">{{ tr('移动到…', 'Move to…') }}</span>
        </button></Hint
      >
      <Hint :text="tr('清理历史', 'Clear history')"
        ><button
          type="button"
          class="btn"
          :aria-label="tr('清理历史', 'Clear history')"
          :disabled="!count"
          @click="emit('prune')"
        >
          <Icon name="eraser" /><span class="sl-action-label">{{ tr('清理历史', 'Clear history') }}</span>
        </button></Hint
      >
      <Hint :text="tr('归档会话', 'Archive sessions')"
        ><button
          type="button"
          class="btn"
          :aria-label="tr('归档会话', 'Archive sessions')"
          :disabled="!count"
          @click="emit('archive')"
        >
          <Icon name="archive" /><span class="sl-action-label">{{ tr('归档', 'Archive') }}</span>
        </button></Hint
      >
      <Hint :text="tr('删除', 'Delete')"
        ><button
          type="button"
          class="btn danger solid"
          :aria-label="tr('删除', 'Delete')"
          :disabled="!count"
          @click="emit('delete')"
        >
          <Icon name="trash-2" /><span class="sl-action-label">{{ tr('删除', 'Delete') }}</span>
        </button></Hint
      >
    </div>
  </div>
</template>
<style scoped>
.sl-select-bar {
  display: grid;
  gap: 6px;
  container-type: inline-size;
}
.subagents .sl-select-actions {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
/* A narrow dock says only how many are chosen, and its buttons show their icons alone. */
.sl-chosen-short {
  display: none;
}
@container (max-width: 340px) {
  .sl-chosen-full {
    display: none;
  }
  .sl-chosen-short {
    display: inline;
  }
}
@container (max-width: 460px) {
  .sl-action-label {
    display: none;
  }
}
.sl-select-head {
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--fg-muted);
  font-size: 13px;
}
.sl-chosen {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}
.sl-select-head .btn.icon-only .icon {
  width: 16px;
  height: 16px;
}
.sl-select-actions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}
.sl-select-actions .btn {
  padding-inline: 6px;
  white-space: nowrap;
  min-width: 0;
}
.sl-select-actions .icon {
  width: 16px;
  height: 16px;
}
.sl-select-actions .btn:not(.danger) .icon {
  color: var(--fg-subtle);
}
</style>
