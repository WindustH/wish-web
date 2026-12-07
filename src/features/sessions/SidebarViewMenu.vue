<script setup lang="ts" generic="K extends string">
import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import Menu from '../../ui/components/Menu.vue';
import Icon from '../../ui/components/Icon.vue';
const props = defineProps<{
  modelValue: K;
  choices: readonly { key: K; title: string; icon?: string; label?: string; shortTitle?: string }[];
}>();
const emit = defineEmits<{ 'update:modelValue': [value: K] }>();
const current = computed(() => props.choices.find((v) => v.key === props.modelValue) ?? props.choices[0]!);
const items = computed(() =>
  props.choices.map((v) => ({
    ...v,
    label: v.label ?? v.title,
    checked: current.value.key === v.key,
    role: 'menuitemradio' as const,
  })),
);
function select(key: string) {
  const choice = props.choices.find((v) => v.key === key);
  if (choice) emit('update:modelValue', choice.key);
}
</script>
<template>
  <Menu :items="items" @select="select"
    ><template #trigger
      ><button
        type="button"
        class="btn ghost sidebar-view-menu"
        :aria-label="tr(`切换视图：${current.title}`, `Switch view: ${current.title}`)"
        :data-hint="current.title"
      >
        <span :class="{ 'full-title': current.shortTitle }">{{ current.title }}</span><span
          v-if="current.shortTitle"
          class="short-title"
          >{{ current.shortTitle }}</span
        ><Icon name="chevron-down" :size="14" /></button></template
  ></Menu>
</template>
<style scoped>
.sidebar-view-menu {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px 5px;
  min-height: 36px;
  font: inherit;
  color: var(--fg);
}
.sidebar-view-menu span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sidebar-view-menu .icon {
  flex: none;
}
.short-title {
  display: none;
}
@container (max-width:300px) {
  .sidebar-view-menu {
    font-size: 13px;
    padding-inline: 2px;
    gap: 2px;
  }
  .full-title {
    display: none;
  }
  .short-title {
    display: inline;
  }
}
</style>
