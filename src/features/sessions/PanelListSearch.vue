<script setup lang="ts">
import Icon from '../../ui/components/Icon.vue';
const query = defineModel<string>({ required: true });
defineProps<{ label: string; placeholder: string }>();
</script>
<template>
  <label class="panel-list-search">
    <Icon name="search" :size="14" />
    <input v-model="query" type="search" :placeholder="placeholder" :aria-label="label" />
  </label>
</template>
<style scoped>
.panel-list-search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 150px;
  min-width: min(150px, 100%);
  height: 32px;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-raised);
  color: var(--fg-subtle);
  box-sizing: border-box;
  transition: border-color var(--dur-fast);
}
.panel-list-search:focus-within {
  border-color: var(--accent);
}
.panel-list-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--fg);
  font-size: 12.5px;
  text-overflow: ellipsis;
  outline: none;
}
@media (max-width: 899px) {
  .panel-list-search {
    background: var(--bg-group);
    border: 0;
    border-radius: 16px;
  }
}
</style>
