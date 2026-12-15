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
const tags = computed(() => (props.item.kind === 'session' ? (props.item.tags ?? []) : []));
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
        <button type="button" :aria-pressed="chosen" @click.stop="emit('toggle', $event.shiftKey)">
          {{ sessionTitle(item) }}
        </button>
        <span v-if="item.running" class="data-running">{{ tr('运行中', 'Running') }}</span>
      </div>
      <div class="data-meta">
        <small class="data-about" v-if="about" :title="about">{{ about }}</small>
        <time :title="fmtDateTime(item.updated_at)">{{ relTime(item.updated_at, i18n.t) }}</time>
      </div>
      <div v-if="item.parent_id || tags.length" class="data-context">
        <small v-if="item.parent_id" class="parent-label" :title="item.parent_name || item.parent_id">
          {{ tr('子代理', 'Subagent') }} · {{ item.parent_name || item.parent_id.slice(0, 8) }}
        </small>
        <span v-for="tag in tags.slice(0, 2)" :key="tag" class="tag-chip">{{ tag }}</span>
        <span v-if="tags.length > 2" class="tag-chip" :data-hint="tags.slice(2).join(' · ')"
          >+{{ tags.length - 2 }}</span
        >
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
  grid-template-columns: var(--check-column) minmax(0, 1fr) 22% 6.75rem 32px;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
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
  height: 40px;
}
.data-main,
.data-title,
.data-meta,
.data-context,
.composition {
  min-width: 0;
}
.data-main {
  display: grid;
  gap: 3px;
}
.data-title,
.data-meta,
.data-context {
  display: flex;
  align-items: center;
  gap: 6px;
}
.data-title button,
.data-about,
.parent-label,
.tag-chip,
.composition small {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  min-width: 0;
}
.data-title button {
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  font-weight: 550;
  text-align: start;
  cursor: pointer;
}

.data-meta,
.data-context,
.composition small {
  color: var(--fg-muted);
  font-size: 12px;
  line-height: 1.35;
}
.data-meta small,
.parent-label {
  font-size: inherit;
}
.data-meta time {
  flex: none;
  white-space: nowrap;
}
.data-meta small + time::before {
  content: '·';
  margin-inline-end: 6px;
}
.data-running {
  color: var(--ok);
  font-size: 11px;
  white-space: nowrap;
}
.data-context {
  flex-wrap: wrap;
  gap: 3px 6px;
}
.parent-label {
  max-width: 100%;
}
.tag-chip {
  max-width: 10em;
}
.composition {
  display: grid;
  gap: 4px;
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.data-figure {
  font-size: 14px;
  line-height: 1.2;
  font-weight: 600;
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
@container (max-width: 555px) {
  .data-row {
    grid-template-columns: 24px minmax(0, 1fr) 6.3rem 28px;
    gap: 7px 6px;
    padding: 10px 6px 12px;
  }
  .data-meter {
    grid-column: 2 / 4;
    grid-row: 2;
    height: 4px;
  }
  .composition small,
  .data-context {
    font-size: 11px;
  }
  .data-figure {
    font-size: 13px;
  }
  .data-meta {
    flex-wrap: wrap;
    gap: 2px 5px;
  }
}
</style>
