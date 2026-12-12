<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, toRef, watch } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import CommandPanel from '../../ui/components/CommandPanel.vue';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import { modelLabel } from '../../domain/providers/modelLabel.ts';
import { presetBrand, providerTitles } from '../../domain/providers/providerPresentation.ts';
import { useModelCatalog } from '../../domain/providers/useModelCatalog.ts';
import type { ModelInfo } from '../../core/provider-catalog.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { errorText } from '../../core/errors.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { useSessionSelection, type ModelSelection } from './useSessionSelection.ts';
import { resolvedEffort } from './reasoningLabels.ts';
import { formatEffortName, resolveModelEfforts, type ModelEffortSpec } from './modelEfforts.ts';
import SelectionStatus from './SelectionStatus.vue';

const panel = ref<InstanceType<typeof CommandPanel>>();
const searchInput = ref<HTMLInputElement>();
const listRef = ref<HTMLElement>();
const props = defineProps<{ sessionId?: string; selection?: ModelSelection }>();
const emit = defineEmits<{ close: []; select: [value: ModelSelection] }>();

const isMobile = useIsMobile();
const { snapshot, loading, saving, error, conflict, reload, save } = useSessionSelection(
  toRef(props, 'sessionId'),
  toRef(props, 'selection'),
  (value) => emit('select', value),
);
const catalog = useModelCatalog(false);
void catalog.reload();
const titles = computed(() => providerTitles(catalog.groups.value.map((group) => group.provider)));

const query = ref('');
const highlightedIndex = ref(0);
const expandedKey = ref<string | null>(null);
const closing = ref(false);

// Desktop hover/keyboard Thinking Effort side flyout state
const flyoutKey = ref<string | null>(null);
const flyoutFocused = ref(false);
const flyoutEffortIndex = ref(0);
const flyoutPos = ref<{ top: number; left: number; side: 'left' | 'right' } | null>(null);
let closeFlyoutTimer: ReturnType<typeof setTimeout> | undefined;

const keyOf = (provider: string, model: string) => JSON.stringify([provider, model]);
const currentModelKey = computed(() =>
  snapshot.value ? keyOf(snapshot.value.provider, snapshot.value.model) : '',
);

interface ModelChoice {
  key: string;
  title: string;
  vision: boolean;
  search: string;
  description?: string;
  disabled: boolean;
  group: string;
  groupKey: string;
  brand: string;
  provider: string;
  model: string;
  rawModel: ModelInfo;
  providerEfforts: Record<string, string | number>;
  isCurrent: boolean;
  efforts: ModelEffortSpec;
  activeEffort: string;
  effortText: string;
}

const choices = computed<ModelChoice[]>(() =>
  catalog.groups.value.flatMap((group) => {
    const { provider } = group;
    const brand = presetBrand(provider.preset);
    const title = titles.value.get(provider.id) ?? provider.id;
    const models = [...group.models];
    if (snapshot.value?.provider === provider.id && !models.some((model) => model.id === snapshot.value!.model)) {
      models.unshift({ id: snapshot.value.model, source: 'current' });
    }
    return models.map((model) => {
      const k = keyOf(provider.id, model.id);
      const isCurrent = k === currentModelKey.value;
      const efforts = resolveModelEfforts(
        model,
        provider.reasoning_efforts,
        isCurrent ? snapshot.value?.reasoning_effort : undefined,
      );
      const activeEffort = isCurrent
        ? resolvedEffort(snapshot.value?.reasoning_effort, model, provider.reasoning_efforts)
        : efforts.defaultEffort;
      const display = modelLabel(model.id);
      return {
        key: k,
        title: display,
        vision: model.input_modalities?.includes('image') === true,
        search: `${display} ${model.id} ${model.display_name ?? ''} ${title}`.toLocaleLowerCase(),
        description: model.source === 'current' ? tr('目录中未找到', 'Not found in catalog') : undefined,
        disabled: model.source === 'current',
        group: title,
        groupKey: provider.id,
        brand,
        provider: provider.id,
        model: model.id,
        rawModel: model,
        providerEfforts: provider.reasoning_efforts,
        isCurrent,
        efforts,
        activeEffort,
        effortText: efforts.unsupported ? '' : formatEffortName(activeEffort),
      };
    });
  }),
);

const filtered = computed<ModelChoice[]>(() => {
  const terms = query.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return choices.value;
  return choices.value.filter((item) => terms.every((term) => item.search.includes(term)));
});

const grouped = computed(() => {
  const groups: Array<{ key: string; title: string; brand: string; items: Array<{ choice: ModelChoice; index: number }> }> = [];
  const byKey = new Map<string, (typeof groups)[number]>();
  filtered.value.forEach((choice, index) => {
    let bucket = byKey.get(choice.groupKey);
    if (!bucket) {
      bucket = { key: choice.groupKey, title: choice.group, brand: choice.brand, items: [] };
      byKey.set(choice.groupKey, bucket);
      groups.push(bucket);
    }
    bucket.items.push({ choice, index });
  });
  return groups;
});

const choiceByKey = computed(() => new Map(choices.value.map((item) => [item.key, item])));
const flyoutChoice = computed(() => (flyoutKey.value ? choiceByKey.value.get(flyoutKey.value) ?? null : null));
const flyoutZIndex = computed(() => (panel.value?.layer ?? 61) + 4);

function hasEfforts(choice: ModelChoice): boolean {
  return !choice.disabled && !choice.efforts.unsupported && choice.efforts.options.length > 0;
}

function clearFlyoutTimer() {
  if (closeFlyoutTimer !== undefined) {
    clearTimeout(closeFlyoutTimer);
    closeFlyoutTimer = undefined;
  }
}

function closeFlyout() {
  clearFlyoutTimer();
  flyoutKey.value = null;
  flyoutFocused.value = false;
  flyoutPos.value = null;
}

function scheduleCloseFlyout() {
  clearFlyoutTimer();
  closeFlyoutTimer = setTimeout(() => {
    flyoutKey.value = null;
    flyoutFocused.value = false;
    flyoutPos.value = null;
  }, 150);
}

function positionFlyoutFor(rowEl: HTMLElement, optionCount: number) {
  const panelEl = rowEl.closest<HTMLElement>('.command-panel');
  const rowRect = rowEl.getBoundingClientRect();
  const panelRect = panelEl?.getBoundingClientRect() ?? rowRect;
  const flyoutWidth = 196;
  const estHeight = 34 + optionCount * 34 + 14;
  const gap = 8;

  let side: 'left' | 'right' = 'right';
  let left = panelRect.right + gap;
  if (left + flyoutWidth > window.innerWidth - 10) {
    const leftCandidate = panelRect.left - gap - flyoutWidth;
    if (leftCandidate >= 10) {
      side = 'left';
      left = leftCandidate;
    } else {
      left = Math.max(10, window.innerWidth - flyoutWidth - 10);
    }
  }
  const top = Math.max(12, Math.min(rowRect.top - 32, window.innerHeight - estHeight - 12));
  flyoutPos.value = { top: Math.round(top), left: Math.round(left), side };
}

function openFlyoutFor(choice: ModelChoice, rowEl: HTMLElement | null, focus = false) {
  clearFlyoutTimer();
  if (isMobile.value || !hasEfforts(choice) || !rowEl) {
    closeFlyout();
    return;
  }
  flyoutKey.value = choice.key;
  const idx = choice.efforts.options.findIndex((opt) => opt.value === choice.activeEffort);
  flyoutEffortIndex.value = idx >= 0 ? idx : 0;
  flyoutFocused.value = focus;
  positionFlyoutFor(rowEl, choice.efforts.options.length);
}

function onRowEnter(choice: ModelChoice, index: number, event: PointerEvent) {
  if (isMobile.value || event.pointerType === 'touch') return;
  highlightedIndex.value = index;
  if (hasEfforts(choice)) {
    openFlyoutFor(choice, event.currentTarget as HTMLElement, false);
  } else {
    scheduleCloseFlyout();
  }
}

function onRowLeave(event: PointerEvent) {
  if (isMobile.value || event.pointerType === 'touch') return;
  scheduleCloseFlyout();
}

function toggleMobileExpand(choice: ModelChoice) {
  if (!hasEfforts(choice)) return;
  expandedKey.value = expandedKey.value === choice.key ? null : choice.key;
}

function onRowClick(choice: ModelChoice) {
  if (choice.disabled || loading.value || saving.value || closing.value) return;
  if (isMobile.value && choice.isCurrent && hasEfforts(choice)) {
    toggleMobileExpand(choice);
    return;
  }
  void apply(choice.key);
}

async function apply(value: string, effort?: string) {
  if (loading.value || saving.value || closing.value || !snapshot.value) return;
  const choice = choiceByKey.value.get(value);
  if (!choice || choice.disabled) return;
  closeFlyout();

  const finishClose = () => {
    closing.value = true;
    panel.value?.close();
  };

  if (effort !== undefined) {
    if (choice.isCurrent && effort === choice.activeEffort) {
      finishClose();
      return;
    }
    const idx = filtered.value.findIndex((item) => item.key === choice.key);
    if (idx >= 0) highlightedIndex.value = idx;
    const body = choice.isCurrent
      ? { reasoning_effort: effort }
      : { provider: choice.provider, model: choice.model, reasoning_effort: effort };
    if (await save(body)) finishClose();
    return;
  }

  if (choice.isCurrent) {
    finishClose();
    return;
  }
  const idx = filtered.value.findIndex((item) => item.key === choice.key);
  if (idx >= 0) highlightedIndex.value = idx;
  if (await save({ provider: choice.provider, model: choice.model })) finishClose();
}

function findRowEl(index: number): HTMLElement | null {
  const item = filtered.value[index];
  if (!item || !listRef.value) return null;
  for (const el of listRef.value.querySelectorAll<HTMLElement>('[data-choice-key]')) {
    if (el.dataset.choiceKey === item.key) return el;
  }
  return null;
}

function scrollHighlightedIntoView() {
  void nextTick(() => {
    findRowEl(highlightedIndex.value)?.scrollIntoView({ block: 'nearest' });
  });
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;

  if (flyoutFocused.value && flyoutChoice.value) {
    const opts = flyoutChoice.value.efforts.options;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      flyoutEffortIndex.value = (flyoutEffortIndex.value + 1) % opts.length;
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      flyoutEffortIndex.value = (flyoutEffortIndex.value - 1 + opts.length) % opts.length;
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const opt = opts[flyoutEffortIndex.value];
      if (opt) void apply(flyoutChoice.value.key, opt.value);
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeFlyout();
      return;
    }
  }

  const count = filtered.value.length;
  if (!count) return;

  if (event.key === 'ArrowDown') {
    event.preventDefault();
    closeFlyout();
    highlightedIndex.value = (highlightedIndex.value + 1) % count;
    scrollHighlightedIntoView();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    closeFlyout();
    highlightedIndex.value = (highlightedIndex.value - 1 + count) % count;
    scrollHighlightedIntoView();
  } else if (event.key === 'ArrowRight' && !isMobile.value) {
    const input = searchInput.value;
    const atEnd = !input || (input.selectionStart === input.value.length && input.selectionEnd === input.value.length);
    const choice = filtered.value[highlightedIndex.value];
    if (atEnd && choice && hasEfforts(choice)) {
      event.preventDefault();
      openFlyoutFor(choice, findRowEl(highlightedIndex.value), true);
    }
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const choice = filtered.value[highlightedIndex.value];
    if (choice && !choice.disabled) void apply(choice.key);
  }
}

// Keep the user's navigation by model identity when a background read adds
// or removes rows. Follow the current model only until they start exploring.
watch(
  [filtered, currentModelKey],
  ([list, cur], [previous, oldCurrent]) => {
    const prior = previous?.[highlightedIndex.value]?.key;
    const follow = !query.value && (!prior || prior === oldCurrent || !previous?.some((item) => item.key === oldCurrent));
    const key = follow ? cur : prior;
    const index = list.findIndex((item) => item.key === key);
    highlightedIndex.value = Math.max(0, index);
    if (follow && index >= 0 && (cur !== oldCurrent || index !== previous?.findIndex((item) => item.key === key))) {
      scrollHighlightedIntoView();
    }
    if (flyoutKey.value) {
      const row = list.find((item) => item.key === flyoutKey.value);
      if (!row || !hasEfforts(row)) closeFlyout();
      else if (flyoutEffortIndex.value >= row.efforts.options.length) flyoutEffortIndex.value = 0;
    }
  },
  { immediate: true, flush: 'post' },
);

watch(query, () => {
  highlightedIndex.value = 0;
  closeFlyout();
});

onBeforeUnmount(clearFlyoutTimer);
</script>

<template>
  <CommandPanel ref="panel" :title="i18n.t('model.title')" @close="emit('close')">
    <div class="mp-root">
      <div class="mp-search">
        <Icon name="search" :size="15" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="query"
          type="search"
          data-initial-focus
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="filtered.length > 0"
          :placeholder="i18n.t('model.search')"
          :aria-label="i18n.t('model.search')"
          :disabled="saving && !closing"
          @keydown="onKeydown"
          autocomplete="off"
          spellcheck="false"
        />
      </div>

      <SelectionStatus
        :running="snapshot?.running"
        :error="error"
        :conflict="conflict"
        :loading="loading"
        :saving="saving && !closing"
        :busy="loading || (saving && !closing) || (!choices.length && catalog.pending.value)"
        :loading-text="i18n.t('model.loading')"
        @retry="reload"
      >
        <div v-if="catalog.error.value" class="command-status load-error" role="alert">
          {{ errorText(catalog.error.value)
          }}<button class="btn ghost sm" @click="catalog.reload">{{ i18n.t('common.retry') }}</button>
        </div>
      </SelectionStatus>

      <div
        ref="listRef"
        class="mp-list"
        role="listbox"
        :aria-label="i18n.t('model.title')"
        @scroll.passive="closeFlyout"
      >
        <template v-for="(group, gIdx) in grouped" :key="group.key">
          <div class="mp-group-head" :class="{ spaced: gIdx > 0 }">
            <span>{{ group.title }}</span>
          </div>
          <div v-for="{ choice, index } in group.items" :key="choice.key" class="mp-item-wrap">
            <div
              class="mp-row"
              role="option"
              :data-choice-key="choice.key"
              :aria-selected="choice.isCurrent"
              :aria-disabled="choice.disabled || undefined"
              :class="{
                current: choice.isCurrent,
                highlighted: index === highlightedIndex || flyoutKey === choice.key,
                disabled: choice.disabled,
              }"
              @pointerenter="onRowEnter(choice, index, $event)"
              @pointerleave="onRowLeave"
              @click="onRowClick(choice)"
            >
              <ProviderIcon :brand="choice.brand" class="mp-row-icon" />
              <span class="mp-row-main">
                <span class="mp-row-name">{{ choice.title }}</span>
                <span v-if="choice.effortText" class="mp-row-effort">{{ choice.effortText }}</span>
                <small v-else-if="choice.description" class="mp-row-desc">{{ choice.description }}</small>
              </span>
              <span class="mp-row-tail">
                <Hint v-if="choice.vision" :text="i18n.t('model.visionHint')">
                  <span class="mp-row-vision" :aria-label="i18n.t('model.vision')">
                    <Icon name="image" :size="13" aria-hidden="true" />
                  </span>
                </Hint>
                <Icon v-if="choice.isCurrent" name="check" :size="15" class="mp-row-check" aria-hidden="true" />
                <button
                  v-if="isMobile && hasEfforts(choice)"
                  type="button"
                  class="mp-effort-toggle"
                  :class="{ open: expandedKey === choice.key }"
                  :aria-label="i18n.t('reasoning.title')"
                  :aria-expanded="expandedKey === choice.key"
                  @click.stop="toggleMobileExpand(choice)"
                >
                  <Icon :name="expandedKey === choice.key ? 'chevron-down' : 'chevron-right'" :size="15" />
                </button>
                <Icon
                  v-else-if="!isMobile && hasEfforts(choice)"
                  name="chevron-right"
                  :size="14"
                  class="mp-row-chevron"
                  aria-hidden="true"
                />
              </span>
            </div>

            <!-- Mobile inline Thinking Effort chips -->
            <div v-if="isMobile && expandedKey === choice.key && hasEfforts(choice)" class="mp-mobile-efforts">
              <span class="mp-mobile-efforts-label">{{ tr('思考强度', 'Thinking effort') }}</span>
              <div class="mp-mobile-efforts-pills">
                <button
                  v-for="opt in choice.efforts.options"
                  :key="opt.value"
                  type="button"
                  class="mp-effort-pill"
                  :class="{ active: opt.value === choice.activeEffort }"
                  :disabled="(saving && !closing) || loading"
                  @click.stop="apply(choice.key, opt.value)"
                >
                  <span>{{ opt.label }}</span>
                  <Icon v-if="opt.value === choice.activeEffort" name="check" :size="13" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </template>

        <p v-if="!filtered.length && !loading && !catalog.pending.value" class="mp-empty">
          {{ i18n.t('picker.empty') }}
        </p>
      </div>

      <div
        v-if="catalog.groups.value.some((g) => g.error || (!g.loading && !g.models.length))"
        class="mp-after"
      >
        <template v-for="group in catalog.groups.value" :key="group.provider.id">
          <div v-if="group.error" class="load-error" role="alert">
            {{ group.provider.id }}: {{ errorText(group.error)
            }}<button class="btn ghost sm" :disabled="group.loading" @click="catalog.reload">
              {{ i18n.t('common.retry') }}
            </button>
          </div>
          <p v-else-if="!group.loading && !group.models.length" class="hint">
            {{ group.provider.id }} · {{ i18n.t('model.noModels') }}
          </p>
        </template>
      </div>
    </div>

    <!-- Desktop Antigravity-style floating Thinking Effort submenu -->
    <Teleport to="body">
      <div
        v-if="!isMobile && flyoutChoice && flyoutPos"
        data-command-popover
        class="mp-flyout"
        :class="`side-${flyoutPos.side}`"
        role="menu"
        :aria-label="tr('思考强度', 'Thinking effort')"
        :style="{ top: `${flyoutPos.top}px`, left: `${flyoutPos.left}px`, zIndex: flyoutZIndex }"
        @pointerenter="clearFlyoutTimer"
        @pointerleave="scheduleCloseFlyout"
      >
        <div class="mp-flyout-head">{{ tr('思考强度', 'Thinking effort') }}</div>
        <button
          v-for="(opt, idx) in flyoutChoice.efforts.options"
          :key="opt.value"
          type="button"
          role="menuitemradio"
          :aria-checked="opt.value === flyoutChoice.activeEffort"
          class="mp-flyout-item"
          :class="{
            active: opt.value === flyoutChoice.activeEffort,
            highlighted: flyoutFocused && idx === flyoutEffortIndex,
          }"
          :disabled="(saving && !closing) || loading"
          @pointerenter="
            flyoutFocused = true;
            flyoutEffortIndex = idx;
          "
          @click="apply(flyoutChoice.key, opt.value)"
        >
          <span>{{ opt.label }}</span>
          <Icon v-if="opt.value === flyoutChoice.activeEffort" name="check" :size="15" aria-hidden="true" />
        </button>
      </div>
    </Teleport>
  </CommandPanel>
</template>

<style scoped>
.mp-root {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.mp-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 46px 0 14px;
  border-bottom: 1px solid var(--line);
  color: var(--fg-subtle);
}
.mp-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--fg);
  font: 400 13.5px/1.4 var(--font);
  outline: none;
}
.mp-search input::placeholder {
  color: var(--fg-placeholder, var(--fg-subtle));
}
.mp-list {
  flex: 1;
  min-height: 0;
  max-height: min(64dvh, 480px);
  overflow: hidden auto;
  overscroll-behavior: contain;
  padding: 4px 6px 8px;
}
.mp-group-head {
  display: flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--fg-subtle);
}
.mp-group-head.spaced {
  margin-top: 6px;
  padding-top: 5px;
  border-top: 1px solid var(--line);
  height: 29px;
}
.mp-item-wrap {
  display: flex;
  flex-direction: column;
}
.mp-row {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
  padding: 0 8px 0 10px;
  border-radius: 8px;
  cursor: pointer;
  user-select: none;
  transition: background var(--dur-fast), color var(--dur-fast);
}
.mp-row.disabled {
  opacity: 0.5;
  cursor: default;
}
.mp-row.highlighted:not(.disabled) {
  background: var(--bg-hover);
}
.mp-row.current {
  background: var(--accent-soft);
}
.mp-row.current.highlighted {
  background: color-mix(in srgb, var(--accent) 18%, var(--bg-hover));
}
.mp-row-icon {
  width: 15px;
  height: 15px;
  flex: none;
}
.mp-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 8px;
  overflow: hidden;
}
.mp-row-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 500 13.5px/1.35 var(--font);
  color: var(--fg);
}
.mp-row.current .mp-row-name {
  color: var(--accent);
}
.mp-row-effort {
  flex: none;
  font: 400 12.5px/1.35 var(--font);
  color: var(--fg-subtle);
  white-space: nowrap;
}
.mp-row.current .mp-row-effort {
  color: color-mix(in srgb, var(--accent) 78%, var(--fg-subtle));
}
.mp-row-desc {
  flex: none;
  font-size: 11px;
  color: var(--fg-subtle);
}
.mp-row-tail {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.mp-row-vision {
  display: inline-flex;
  align-items: center;
  color: var(--fg-faint);
}
.mp-row-check {
  color: var(--accent);
}
.mp-row-chevron {
  color: var(--fg-faint);
  transition: color var(--dur-fast), transform var(--dur-fast);
}
.mp-row.highlighted .mp-row-chevron {
  color: var(--fg-muted);
}
.mp-effort-toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--fg-subtle);
  cursor: pointer;
}
.mp-effort-toggle.open {
  background: var(--bg-hover);
  color: var(--fg);
}
.mp-mobile-efforts {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 2px 6px 6px 28px;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--bg-sunken);
  border: 1px solid var(--line);
}
.mp-mobile-efforts-label {
  font-size: 11px;
  font-weight: 500;
  color: var(--fg-subtle);
}
.mp-mobile-efforts-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.mp-effort-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--bg-raised);
  color: var(--fg-muted);
  font: 500 12.5px/1.3 var(--font);
  cursor: pointer;
}
.mp-effort-pill.active {
  border-color: color-mix(in srgb, var(--accent) 45%, transparent);
  background: var(--accent-soft);
  color: var(--accent);
}
.mp-empty {
  margin: 20px 0;
  text-align: center;
  font-size: 13px;
  color: var(--fg-subtle);
}
.mp-after {
  flex: none;
  max-height: 24dvh;
  overflow: auto;
  padding: 4px 12px 10px;
  border-top: 1px solid var(--line);
}
.mp-after > .hint {
  margin: 4px 0 0;
  font-size: 12px;
}

@media (max-width: 899px) {
  .mp-row {
    height: 42px;
    padding: 0 4px 0 10px;
  }
  .mp-row-name {
    font-size: 14px;
  }
  .mp-row-effort {
    font-size: 12px;
  }
}
</style>

<style>
.mp-flyout {
  position: fixed;
  width: 196px;
  padding: 6px;
  border-radius: 12px;
  border: 1px solid var(--line-strong);
  background: var(--bg-overlay, var(--bg));
  color: var(--fg);
  box-shadow: var(--shadow-pop);
  display: flex;
  flex-direction: column;
  gap: 2px;
  animation: mp-flyout-in 120ms var(--ease-out);
}
/* Invisible hover bridge across the 8px gap between panel and flyout */
.mp-flyout::before {
  content: '';
  position: absolute;
  top: -8px;
  bottom: -8px;
  width: 14px;
}
.mp-flyout.side-right::before {
  left: -14px;
}
.mp-flyout.side-left::before {
  right: -14px;
}
.mp-flyout-head {
  padding: 4px 10px 5px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--fg-subtle);
  user-select: none;
}
.mp-flyout-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 34px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--fg);
  font: 400 13.5px/1.35 var(--font);
  text-align: left;
  cursor: pointer;
  transition: background var(--dur-fast), color var(--dur-fast);
}
.mp-flyout-item:hover,
.mp-flyout-item.highlighted {
  background: var(--bg-hover);
}
.mp-flyout-item.active {
  font-weight: 500;
  color: var(--accent);
}
@keyframes mp-flyout-in {
  from {
    opacity: 0;
    transform: translateX(-4px);
  }
}
</style>
