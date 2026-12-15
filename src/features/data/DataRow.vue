<script setup lang="ts">
import { computed } from 'vue';
import DataCheckbox from './DataCheckbox.vue';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import type { SessionBytes, SessionStorage } from '../../core/api/endpoints.ts';
import { sessionTitle } from '../../core/state/sessionsSlice.ts';
import { fmtBytes, fmtDateTime, relTime } from '../../core/util/fmt.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { modelLabel } from '../../domain/providers/modelLabel.ts';

export type DataItem = { kind: 'session' } & SessionStorage;
const props = defineProps<{
  item: DataItem;
  metric: keyof SessionBytes;
  maximum: number;
  parts: { key: keyof SessionBytes; label: string; color: string }[];
  actions: MenuItem[];
  chosen: boolean;
}>();
const emit = defineEmits<{ toggle: [shift: boolean]; act: [key: string] }>();
const amount = computed(() => props.item.bytes[props.metric] ?? 0);
const width = computed(() => (props.maximum ? `${(amount.value / props.maximum) * 100}%` : '0%'));
const shownParts = computed(() =>
  props.parts.filter(
    (part) => (props.metric === 'total' || part.key === props.metric) && (props.item.bytes[part.key] ?? 0) > 0,
  ),
);
const breakdown = computed(() =>
  [
    `${tr('合计', 'Total')} ${fmtBytes(props.item.bytes.total)}`,
    ...props.parts.map((part) => part.label + ' ' + fmtBytes(props.item.bytes[part.key] ?? 0)),
  ].join(' · '),
);
// Show the session's model before its stored parts.
const about = computed(() => modelLabel(props.item.model ?? '') || props.item.model || '');
const tags = computed(() => props.item.tags ?? []);
const parent = computed(() =>
  props.item.parent_id
    ? `${tr('子代理', 'Subagent')} · ${props.item.parent_name || props.item.parent_id.slice(0, 8)}`
    : '',
);
</script>

<template>
  <article class="data-row" :class="{ chosen }" @click="emit('toggle', $event.shiftKey)">
    <DataCheckbox
      class="data-row-select"
      :checked="chosen"
      :label="tr('选择会话', 'Select session') + ' · ' + sessionTitle(item)"
      @toggle="(shift) => emit('toggle', shift)"
    />
    <div class="data-main">
      <div class="data-title">
        <button
          type="button"
          :aria-pressed="chosen"
          :data-hint="sessionTitle(item)"
          @click.stop="emit('toggle', $event.shiftKey)"
        >
          {{ sessionTitle(item) }}
        </button>
        <span v-if="item.running" class="data-running">{{ tr('运行中', 'Running') }}</span>
        <span v-if="parent" class="data-parent" :data-hint="parent">
          <Icon name="subagent" :size="14" />
          <span class="visually-hidden">{{ parent }}</span>
          <span aria-hidden="true">{{ item.parent_name || item.parent_id?.slice(0, 8) }}</span>
        </span>
        <span v-if="tags.length" class="data-tags" :data-hint="tags.join(' · ')">
          <Icon name="tag" :size="13" />{{ tags.length }}
        </span>
      </div>
      <div class="data-meta">
        <small class="data-about" v-if="about" :title="about">{{ about }}</small>
        <time :title="fmtDateTime(item.updated_at)">{{ relTime(item.updated_at, i18n.t) }}</time>
      </div>
    </div>
    <span class="data-meter" :data-hint="breakdown" role="img" :aria-label="breakdown">
      <span class="data-fill" :style="{ width }">
        <i
          v-for="part in shownParts"
          :key="part.key"
          :style="{ flexGrow: item.bytes[part.key], background: part.color }"
        />
      </span>
    </span>
    <div class="composition" :data-hint="breakdown">
      <strong class="data-figure">{{ fmtBytes(amount) }}</strong>
      <small v-if="metric !== 'total'">{{ tr('共 ', 'Total ') + fmtBytes(item.bytes.total) }}</small>
    </div>
    <span class="data-row-menu" @click.stop
      ><Menu
        :items="actions"
        :label="tr('更多操作', 'More actions') + ' · ' + sessionTitle(item)"
        @select="(key) => emit('act', key)"
        ><Icon name="ellipsis-vertical" /></Menu
    ></span>
  </article>
</template>
<style scoped>
.data-row {
  display: grid;
  --check-column: 24px;
  grid-template-columns: var(--check-column) minmax(0, 1fr) 16% 5.85rem 28px;
  align-items: center;
  gap: 9px;
  padding: 3px 10px;
  border-top: 1px solid var(--line);
  cursor: pointer;
}
@media (hover: hover) {
  .data-row:hover {
    background: var(--bg-hover);
  }
}
.data-row.chosen {
  background: var(--accent-soft);
}
.data-row-select {
  height: 36px;
}
.data-main {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) min(32%, 8.6rem) 4.65rem;
  gap: 10px;
  align-items: center;
}
.data-title,
.data-parent,
.data-tags {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  white-space: nowrap;
}
.data-title button,
.data-parent span[aria-hidden],
.data-meta > *,
.composition small {
  min-width: 0;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.data-title button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: 550 13.5px/1.5 var(--font);
  text-align: start;
  cursor: pointer;
}
.data-running {
  color: var(--fg-muted);
  font-size: 11px;
}
.data-parent,
.data-tags {
  flex: none;
  gap: 3px;
  color: var(--fg-subtle);
  font-size: 11px;
}
.data-parent {
  max-width: 38%;
}
.data-meta {
  display: contents;
}
.data-meta > *,
.composition small {
  color: var(--fg-subtle);
  font-size: 12px;
  line-height: 1.35;
}
.data-meta time {
  grid-column: 3;
  font-variant-numeric: tabular-nums;
}
.composition {
  min-width: 0;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.composition small {
  display: none;
}
.data-figure {
  font-size: 13px;
  line-height: 1.2;
  font-weight: 550;
  white-space: nowrap;
}
.data-meter {
  display: block;
  height: 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--fg) 9%, transparent);
  overflow: hidden;
}
.data-fill {
  display: flex;
  height: 100%;
  overflow: hidden;
  border-radius: inherit;
}
.data-fill i {
  flex-basis: 0;
}
.data-row-menu {
  display: flex;
  align-items: center;
  justify-content: center;
}
.data-row-menu :deep(button) {
  flex: none;
  width: 32px;
  padding: 0;
}
@container (max-width: 650px) {
  .data-parent span[aria-hidden] {
    display: none;
  }
}
@container (max-width: 555px) {
  .data-row {
    grid-template-columns: 24px minmax(0, 1fr) 6.3rem 28px;
    gap: 5px 6px;
    padding: 7px 6px 9px;
  }
  .data-meter {
    grid-column: 2 / 4;
    grid-row: 2;
    height: 4px;
  }
  .data-main {
    grid-template-columns: minmax(0, 1fr);
    gap: 2px;
  }
  .data-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .data-meta time {
    flex: none;
    max-width: 100%;
  }
  .data-meta > *,
  .composition small {
    font-size: 11px;
  }
  .composition small {
    display: block;
    margin-top: 3px;
  }
}
</style>
