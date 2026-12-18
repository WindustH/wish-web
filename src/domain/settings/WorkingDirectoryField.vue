<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import { copyText } from '../../ui/clipboard.ts';
import { toast } from '../../ui/toast.ts';
import DirectoryPicker from '../../ui/components/DirectoryPicker.vue';
import Icon from '../../ui/components/Icon.vue';

const cwd = defineModel<string>({ required: true });
defineProps<{ mobileRow?: boolean; disabled?: boolean }>();
async function copyDirectory() {
  if (await copyText(cwd.value)) toast(tr('已复制路径', 'Path copied'));
}
</script>

<template>
  <div class="workdir-row" :class="mobileRow ? 'mobile-settings-row' : 'set-row'">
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
    <button
      v-if="cwd && cwd !== 'auto'"
      type="button"
      class="btn ghost icon-only workdir-copy"
      :aria-label="tr('复制工作目录路径', 'Copy working directory path')"
      :data-hint="tr('复制工作目录路径', 'Copy working directory path')"
      @click="copyDirectory"
    >
      <Icon name="copy" :size="16" />
    </button>
  </div>
</template>

<style scoped>
.workdir-row {
  position: relative;
  display: block;
  padding: 0;
}
.workdir-row .workdir-field {
  gap: 8px;
  min-width: 0;
}
.workdir-row:has(.workdir-copy) .workdir-field small {
  margin-right: 40px;
}
.workdir-row .workdir-copy {
  position: absolute;
  right: calc(var(--settings-gutter) + 20px);
  top: 50%;
  translate: 0 -50%;
  width: 40px;
  height: 40px;
  color: var(--fg-muted);
}
.workdir-field.set-row {
  display: flex;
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
