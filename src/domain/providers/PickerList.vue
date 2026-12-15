<script setup lang="ts">
import Icon from '../../ui/components/Icon.vue';
import { computed } from 'vue';
import {
  ListboxRoot,
  ListboxFilter,
  ListboxContent,
  ListboxItem,
  ListboxVirtualizer,
  ListboxItemIndicator,
} from 'reka-ui';
import { i18n } from '../../core/i18n/index.ts';
import ProviderIcon from './ProviderIcon.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { pickerFingerprint, pickerHeading } from '../../ui/pickerFingerprint.ts';

import type { PickerItem } from './types.ts';
const props = withDefaults(
  defineProps<{ items: PickerItem[]; placeholder: string; disabled?: boolean; icons?: boolean }>(),
  { icons: true },
);
const emit = defineEmits<{ select: [key: string] }>();
const selected = defineModel<string>();
const query = defineModel<string>('query', { default: '' });
const filtered = computed(() => {
  const terms = query.value.trim().toLocaleLowerCase().split(/\s+/);
  return props.items.filter(
    (item) =>
      item.alwaysVisible ||
      terms.every((term) =>
        `${item.title} ${item.description || ''} ${item.annotation || ''} ${item.group || ''} ${item.search || ''}`
          .toLocaleLowerCase()
          .includes(term),
      ),
  );
});
const rows = computed(
  () =>
    new Map(
      filtered.value.map((item, index, all) => [item.key, { ...item, heading: pickerHeading(item, all[index - 1]) }]),
    ),
);
const keys = computed(() => filtered.value.map((item) => item.key));
const mobile = useIsMobile();
const rowHeight = computed(() => (mobile.value ? 38 : 32));
const estimate = (index: number) => {
  const row = rows.value.get(keys.value[index]!)!;
  // The name occupies 20px. Each secondary line adds 16px plus a 2px gap.
  return rowHeight.value + (row.description ? 18 : 0) + (row.annotation ? 18 : 0) + (row.heading ? 26 : 0);
};
const listHeight = computed(() =>
  keys.value.length ? keys.value.reduce((height, _, index) => height + estimate(index), 0) : 80,
);
const textContent = (key: string) => rows.value.get(key)!.title;
// Reka caches row sizes by index. A stable groupKey reserves the heading's
// height even before its display name arrives; changed rows still remount.
const listFingerprint = computed(() => `${rowHeight.value}:${pickerFingerprint(filtered.value)}`);
</script>

<template>
  <ListboxRoot v-model="selected" class="picker" :disabled="disabled" selection-behavior="replace">
    <div class="picker-search">
      <Icon name="search" :size="16" aria-hidden="true" /><ListboxFilter
        v-model="query"
        data-initial-focus
        :placeholder="placeholder"
        :aria-label="placeholder"
        autocomplete="off"
      />
    </div>
    <slot name="status" />
    <!-- Reka caches virtual rows by index. A changed result set must reset
         both memoized options and the measured group offsets/scroll position. -->
    <div class="picker-viewport" :style="{ height: `min(${listHeight}px, 58dvh, 460px)` }">
      <ListboxContent :key="listFingerprint" class="picker-list" :aria-label="placeholder">
        <ListboxVirtualizer :options="keys" :estimate-size="estimate" :text-content="textContent" :overscan="5">
          <template #default="{ option, virtualItem }">
            <ListboxItem
              :value="option"
              :data-choice-key="option"
              :disabled="rows.get(option)!.disabled"
              class="picker-option"
              :style="{ height: `${estimate(virtualItem.index)}px` }"
              @select="emit('select', option)"
            >
              <div v-if="rows.get(option)!.heading" class="picker-group">
                <ProviderIcon :brand="rows.get(option)!.brand" />{{ rows.get(option)!.group }}
              </div>
              <div class="picker-row">
                <ProviderIcon
                  v-if="!rows.get(option)!.group && icons !== false"
                  :brand="rows.get(option)!.brand"
                  :fallback="rows.get(option)!.icon"
                />
                <div class="picker-label">
                  <span>{{ rows.get(option)!.title }}</span><small v-if="rows.get(option)!.description">{{
                    rows.get(option)!.description
                  }}</small>
                  <small
                    v-if="rows.get(option)!.annotation"
                    class="picker-annotation"
                    :title="rows.get(option)!.annotation"
                  >
                    {{ rows.get(option)!.annotation }}
                  </small>
                </div>
                <slot name="suffix" :item-key="option" />
                <span class="picker-check"
                  ><ListboxItemIndicator><Icon name="check" :size="16" aria-hidden="true" /></ListboxItemIndicator
                ></span>
              </div>
            </ListboxItem>
          </template>
        </ListboxVirtualizer>
        <p v-if="!keys.length" class="hint">{{ i18n.t('picker.empty') }}</p>
      </ListboxContent>
    </div>
    <div v-if="$slots.after" class="picker-after"><slot name="after" /></div>
  </ListboxRoot>
</template>

<style scoped>
.picker {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.picker > :not(.picker-viewport) {
  flex-shrink: 0;
}
/* Notices do not belong to the virtual row estimate: keep their own measured
   space so a short list cannot clip a wrapped explanation or retry control. */
.picker-after {
  display: flow-root;
  max-height: 32dvh;
  overflow: auto;
  overscroll-behavior: contain;
}
.picker-after:empty {
  display: none;
}
.picker-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  margin-bottom: 10px;
}
.picker-search:focus-within {
  border-color: var(--accent);
}
.picker-search input {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  outline: none;
  font: inherit;
}
/* Only the results scroll. The search box stays aligned with the window heading. */
.picker.modal-scroll-region .picker-viewport {
  margin-inline: calc(-1 * var(--body-inset));
}
.picker.modal-scroll-region .picker-list {
  padding-inline: var(--body-inset);
}
.picker-viewport {
  min-height: 0;
  flex-shrink: 1;
  overflow: hidden;
}
@media (prefers-reduced-motion: reduce) {
  .picker-viewport {
    transition: none;
  }
}
.picker-list {
  height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
}
.picker-option {
  display: flex;
  flex-direction: column;
  padding-bottom: 2px;
  box-sizing: border-box;
  width: 100%;
  outline: none;
  cursor: pointer;
}
.picker-option[data-disabled] {
  opacity: 0.5;
  cursor: default;
}
.picker-group {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 26px;
  font-size: 11.5px;
  color: var(--fg-subtle);
  padding-inline: 10px;
}
.picker-group .provider-icon {
  width: 14px;
  height: 14px;
}
.picker-row {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  border-radius: 7px;
  font-size: 14px;
  line-height: 20px;
}
.picker-label .picker-annotation {
  color: var(--fg-muted);
}
.picker-option[data-highlighted] .picker-row {
  background: var(--bg-hover);
}
.picker-option[data-state='checked'] .picker-row {
  background: var(--accent-soft);
  color: var(--accent);
}
.picker-label {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.picker-label span,
.picker-label small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.picker-label small {
  font-size: 12px;
  line-height: 16px;
  color: var(--fg-subtle);
}
.picker-check {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
}
.picker-check :deep(svg) {
  display: block;
}
</style>
