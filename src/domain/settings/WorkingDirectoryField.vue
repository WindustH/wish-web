<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import DirectoryPicker from '../../ui/components/DirectoryPicker.vue';
import Icon from '../../ui/components/Icon.vue';

const cwd = defineModel<string>({ required: true });
defineProps<{ inputId?: string; disabled?: boolean }>();
</script>

<template>
  <div class="workdir-field">
    <input
      :id="inputId"
      v-model="cwd"
      class="input"
      :aria-label="tr('工作目录', 'Working directory')"
      :placeholder="tr('绝对路径', 'Absolute path')"
      :disabled="disabled"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      @focus="cwd === 'auto' && ($event.target as HTMLInputElement).select()"
    />
    <DirectoryPicker v-model="cwd" allow-auto :disabled="disabled">
      <template #trigger>
        <button
          type="button"
          class="btn ghost icon-only"
          :disabled="disabled"
          :aria-label="tr('选择工作目录', 'Choose working directory')"
        >
          <Icon name="folder" />
        </button>
      </template>
    </DirectoryPicker>
    <button
      type="button"
      class="btn ghost sm"
      :disabled="disabled"
      :aria-pressed="cwd === 'auto'"
      @click="cwd = 'auto'"
    >
      {{ tr('自动', 'Auto') }}
    </button>
  </div>
</template>

<style scoped>
.workdir-field {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 4px;
}
.workdir-field .input {
  flex: 1;
  min-width: 0;
}
.workdir-field .btn[aria-pressed='true'] {
  background: var(--accent-soft);
  color: var(--accent);
}
</style>
