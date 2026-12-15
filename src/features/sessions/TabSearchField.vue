<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';

defineOptions({ inheritAttrs: false });
const query = defineModel<string>({ required: true });
defineProps<{ shortcut?: string }>();
const input = useTemplateRef<HTMLInputElement>('input');
function focus() {
  input.value?.focus({ preventScroll: true });
}
function clear() {
  query.value = '';
  focus();
}
defineExpose({ focus });
</script>

<template>
  <div class="tab-search-field" data-sheet-drag-ignore>
    <Icon name="search" :size="16" />
    <input
      ref="input"
      v-model="query"
      type="text"
      inputmode="search"
      enterkeyhint="search"
      autocomplete="off"
      autocapitalize="off"
      :spellcheck="false"
      :aria-label="tr('搜索标签页', 'Search tabs')"
      :placeholder="tr('搜索标签页', 'Search tabs')"
      v-bind="$attrs"
    />
    <button
      v-if="query"
      type="button"
      class="btn ghost icon-only"
      :aria-label="tr('清空搜索', 'Clear search')"
      @mousedown.prevent
      @click="clear"
    >
      <Icon name="x" :size="15" />
    </button>
    <kbd v-else-if="shortcut" class="menu-shortcut">{{ shortcut }}</kbd>
  </div>
</template>

<style scoped>
.tab-search-field {
  display: flex;
  flex: none;
  align-items: center;
  gap: 10px;
  height: 44px;
  padding: 0 12px 0 15px;
  color: var(--fg-subtle);
  border-bottom: 1px solid var(--line);
}
input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: none;
  background: none;
  color: var(--fg);
  font-size: 13.5px;
}
input:focus-visible {
  outline: none;
  box-shadow: none;
}
.tab-search-field:focus-within > .icon {
  color: var(--accent);
}
.tab-search-field .btn {
  width: 32px;
  height: 32px;
  margin-right: -6px;
}
kbd {
  max-width: 44%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
