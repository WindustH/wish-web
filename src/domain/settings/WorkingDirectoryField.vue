<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import DirectoryPicker from '../../ui/components/DirectoryPicker.vue';
import Icon from '../../ui/components/Icon.vue';

const cwd = defineModel<string>({ required: true });
defineProps<{ mobileRow?: boolean; disabled?: boolean }>();
</script>

<template>
  <DirectoryPicker v-model="cwd" allow-auto :disabled="disabled">
    <template #trigger>
      <button
        type="button"
        class="workdir-field"
        :class="mobileRow ? 'mobile-settings-row' : 'set-row'"
        data-setting="cwd"
        :disabled="disabled"
      >
        <span>{{ tr('工作目录', 'Working directory') }}</span>
        <small v-if="cwd === 'auto'">{{ tr('自动分配', 'Automatic') }}</small>
        <small v-else dir="rtl" :title="cwd"
          ><bdi dir="ltr">{{ cwd || tr('选择文件夹', 'Choose folder') }}</bdi></small
        >
        <Icon name="chevron-right" :size="16" />
      </button>
    </template>
  </DirectoryPicker>
</template>

<style scoped>
.workdir-field.set-row {
  display: flex;
  gap: 8px;
  width: 100%;
  border: 0;
  background: transparent;
  color: var(--fg);
  font: 500 var(--settings-row-font)/1.45 var(--font);
  text-align: start;
  cursor: pointer;
}
.workdir-field.set-row > span {
  flex: none;
  margin-inline-end: auto;
}
.workdir-field.set-row small {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--fg-muted);
  font: 400 13px/1.5 var(--font);
}
.workdir-field .icon {
  flex: none;
  color: var(--fg-subtle);
}
@media (hover: hover) {
  .workdir-field:not(:disabled):hover {
    background-color: var(--bg-hover);
  }
}
</style>
