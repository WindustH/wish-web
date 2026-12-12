<script setup lang="ts">
import { computed } from 'vue';
import type { MenuItem } from '../menuTypes.ts';

const props = defineProps<{ items: MenuItem[]; horizontal: boolean }>();
// Keep pairs together when a narrow phone or large type forces four actions
// onto two lines. Individual actions can still wrap inside a pair.
const groups = computed(() => {
  const items = props.items;
  return items.length === 4 ? [items.slice(0, 2), items.slice(2)] : items.map((item) => [item]);
});
</script>

<template>
  <template v-if="horizontal">
    <div v-for="group in groups" :key="group[0]!.key" class="action-group">
      <slot v-for="item in group" :key="item.key" :item="item" />
    </div>
  </template>
  <template v-else>
    <slot v-for="item in items" :key="item.key" :item="item" />
  </template>
</template>
