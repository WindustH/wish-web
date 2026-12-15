<script setup lang="ts">
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
import { PopoverRoot, PopoverTrigger, PopoverPortal, PopoverContent } from 'reka-ui';
import { tr } from '../../core/i18n/tr.ts';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Icon from '../../ui/components/Icon.vue';
import MatchText from '../../ui/components/MatchText.vue';
import { useDialogLayer } from '../../ui/composables/useDialogLayer.ts';
import { useShortcutHint } from '../../ui/composables/useShortcutHint.ts';
import TabSearchField from './TabSearchField.vue';
import { filterTabs, type TabSearchItem } from './sidebarTabs.ts';

const props = defineProps<{ items: TabSearchItem[]; activeId: string }>();
const emit = defineEmits<{ activate: [id: string]; closeTab: [id: string]; closeAll: [] }>();
const { label: shortcut, aria } = useShortcutHint('searchSidebarTabs');
const layer = useDialogLayer(() => 75);
const open = ref(false);
const query = ref('');
const field = useTemplateRef<InstanceType<typeof TabSearchField>>('field');
const results = useTemplateRef<HTMLElement>('results');
const listId = useId();
const matches = computed(() => filterTabs(props.items, query.value));
const cursor = ref(0);
const title = computed(() => tr('搜索标签页', 'Search tabs'));

function reveal() {
  const list = results.value;
  const row = list?.children[cursor.value];
  if (!list || !(row instanceof HTMLElement)) return;
  const bottom = row.offsetTop + row.offsetHeight;
  if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}
function opened() {
  cursor.value = Math.max(
    0,
    props.items.findIndex((tab) => tab.id === props.activeId),
  );
  field.value?.focus();
  requestAnimationFrame(reveal);
}
watch(open, (shown) => {
  if (!shown) query.value = '';
});
watch(query, () => {
  cursor.value = 0;
  results.value?.scrollTo(0, 0);
});
watch(
  () => matches.value.length,
  (n) => {
    cursor.value = Math.min(cursor.value, Math.max(0, n - 1));
  },
);
function choose(id: string) {
  open.value = false;
  emit('activate', id);
}
function closeTab(id: string) {
  emit('closeTab', id);
  field.value?.focus();
}
function closeAll() {
  open.value = false;
  emit('closeAll');
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || !matches.value.length) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    choose(matches.value[cursor.value].id);
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    const n = matches.value.length;
    cursor.value = (cursor.value + (event.key === 'ArrowDown' ? 1 : -1) + n) % n;
    void nextTick(reveal);
  }
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger
      class="btn ghost icon-only tab-search-toggle"
      :aria-label="title"
      :aria-keyshortcuts="aria"
      :data-hint="shortcut ? `${title} · ${shortcut}` : title"
    >
      <Icon name="chevron-down" :size="17" />
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        class="tab-search-pop popup-palette"
        align="start"
        :side-offset="6"
        :collision-padding="10"
        :style="{ zIndex: layer }"
        :aria-label="title"
        data-keyboard-boundary
        @open-auto-focus.prevent="opened"
      >
        <TabSearchField
          ref="field"
          v-model="query"
          :shortcut="shortcut"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-haspopup="grid"
          :aria-controls="listId"
          :aria-activedescendant="matches.length ? `${listId}-${cursor}` : undefined"
          @keydown="keydown"
        />
        <div class="tab-search-heading">
          {{ tr('打开的标签页', 'Open tabs') }}
          <span>{{ query.trim() ? `${matches.length} / ` : '' }}{{ items.length }}</span>
          <button
            type="button"
            class="tab-search-close-all"
            aria-haspopup="dialog"
            :disabled="!!query.trim()"
            :aria-label="tr('关闭全部标签页', 'Close all tabs')"
            @click="closeAll"
          >
            {{ tr('全部关闭', 'Close all') }}
          </button>
        </div>
        <div :id="listId" ref="results" role="grid" :aria-label="tr('打开的标签页', 'Open tabs')" class="tab-results">
          <div
            v-for="(row, index) in matches"
            :id="`${listId}-${index}`"
            :key="row.id"
            class="tab-result"
            role="row"
            :aria-selected="cursor === index"
            :aria-current="row.id === activeId ? 'page' : undefined"
            @pointermove="cursor = index"
            @mousedown.middle.prevent
            @auxclick.middle.prevent="closeTab(row.id)"
          >
            <div role="gridcell" class="tab-result-main">
              <button type="button" class="tab-result-open" :title="row.sub || row.label" @click="choose(row.id)">
                <span class="tab-result-icon">
                  <FileTypeIcon v-if="row.isFile" :name="row.label" :mime="row.mime" :size="17" />
                  <Icon v-else :name="row.icon" :size="17" />
                </span>
                <span class="tab-result-text">
                  <span><MatchText :text="row.label" :query="query" /></span>
                  <small v-if="row.sub"><MatchText :text="row.sub" :query="query" /></small>
                </span>
              </button>
            </div>
            <div role="gridcell">
              <button
                type="button"
                class="btn ghost icon-only tab-result-close"
                :aria-label="tr(`关闭标签页：${row.label}`, `Close tab: ${row.label}`)"
                @mousedown.prevent
                @click="closeTab(row.id)"
              >
                <Icon name="x" :size="14" />
              </button>
            </div>
          </div>
        </div>
        <p v-if="!matches.length" role="status" class="tab-search-empty">
          {{ tr('没有匹配的标签页', 'No matching tabs') }}
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>

<style scoped>
.tab-search-toggle.btn {
  flex: none;
  width: 30px;
  height: 30px;
  margin-right: 3px;
  border-radius: 9px;
  background: var(--bg-raised);
}
.tab-search-toggle.btn:hover,
.tab-search-toggle.btn[data-state='open'] {
  background: var(--bg-active);
  color: var(--fg);
}
:global(.tab-search-pop) {
  width: min(342px, calc(100vw - 20px));
  max-height: min(480px, var(--reka-popover-content-available-height, 75vh));
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line-strong);
  border-radius: var(--popover-radius);
  background: var(--bg);
  box-shadow: var(--shadow-pop);
}
.tab-search-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px 2px 15px;
  color: var(--fg-subtle);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.tab-results {
  position: relative;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 6px 6px;
}
.tab-result {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-right: 5px;
  border-radius: 9px;
}
.tab-result[aria-selected='true'],
.tab-result:focus-within {
  background: var(--bg-hover);
}
.tab-result-main,
.tab-result-text {
  flex: 1;
  min-width: 0;
}
.tab-result-open {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 40px;
  padding: 7px 4px 7px 10px;
  border: 0;
  background: none;
  color: var(--fg);
  text-align: left;
  cursor: pointer;
}
.tab-result-icon {
  display: grid;
  place-items: center;
  width: 22px;
  color: var(--fg-muted);
}
.tab-result-text {
  font: 500 13px/1.45 var(--font);
}
.tab-result-text > * {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tab-result-text small {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--fg-subtle);
}
.tab-search-close-all {
  margin-inline-start: auto;
  padding: 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted);
  font: inherit;
  cursor: pointer;
}
.tab-search-close-all:disabled {
  color: var(--fg-faint);
  cursor: default;
}
.tab-search-close-all:enabled:is(:hover, :focus-visible, :active) {
  background: var(--bg-hover);
  color: var(--danger);
}
.tab-result[aria-current='page'] {
  background: var(--bg-active);
}
.tab-result-close.btn {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--fg-subtle);
}
.tab-result-close.btn:hover {
  background: var(--bg-active);
  color: var(--fg);
}
@media (hover: hover) {
  .tab-result:not(:hover, :focus-within, [aria-selected='true']) .tab-result-close {
    opacity: 0;
  }
}
</style>
