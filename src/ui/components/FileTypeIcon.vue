<script setup lang="ts">
import Icon from './Icon.vue';
import { computed } from 'vue';
import { nerdFileIcon, nerdFolderIcon } from '../nerdFileIcons.ts';

const props = withDefaults(
  defineProps<{
    name?: string;
    mime?: string;
    folder?: boolean;
    open?: boolean;
    size?: number;
  }>(),
  {
    name: '',
    mime: undefined,
    folder: false,
    open: false,
    size: 16,
  },
);

const spec = computed(() =>
  props.folder ? nerdFolderIcon(props.name, props.open) : nerdFileIcon(props.name, props.mime),
);

const style = computed(() => {
  const box = Math.round(props.size * 1.15);
  return {
    width: `${box}px`,
    height: `${props.size}px`,
    fontSize: `${Math.round(props.size * 1.05)}px`,
    ...(spec.value.color ? { color: `var(--file-icon-color, ${spec.value.color})` } : {}),
  };
});
</script>

<template>
  <Icon
    v-if="!folder && (mime === 'application/vnd.wish.elicit+json' || name.endsWith('.elicit.json'))"
    name="elicit"
    :size="size"
  />
  <Icon
    v-else-if="!folder && (mime === 'application/vnd.wish.side-chat+json' || (!mime && name.endsWith('.wishchat')))"
    name="side-question"
    :size="size"
  />
  <i v-else class="nf-file-icon" :style="style" aria-hidden="true">{{ spec.glyph }}</i>
</template>

<style scoped>
.nf-file-icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--mono);
  font-weight: 400;
  font-style: normal;
  font-variant: normal;
  font-feature-settings: normal;
  line-height: 1;
  user-select: none;
  -webkit-font-smoothing: antialiased;
}
</style>
