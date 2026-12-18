<script setup lang="ts">
import { onBeforeUnmount, ref, useId } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { createWebsite } from '../../core/api/endpoints.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import Modal from '../../ui/components/Modal.vue';
const props = defineProps<{ session: string; parent: string | null }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const formId = useId();
const url = ref(''),
  name = ref(''),
  busy = ref(false),
  error = ref('');
const controller = new AbortController();
onBeforeUnmount(() => controller.abort());
async function save() {
  if (busy.value) return;
  try {
    if (!['http:', 'https:'].includes(new URL(url.value.trim()).protocol)) throw new Error();
  } catch {
    error.value = tr('请输入 HTTP 或 HTTPS 地址。', 'Enter an HTTP or HTTPS URL.');
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    await createWebsite(
      props.session,
      { url: url.value.trim(), name: name.value.trim() || undefined, parent: props.parent },
      { signal: controller.signal },
    );
    if (!controller.signal.aborted) emit('saved');
  } catch (e) {
    if (!controller.signal.aborted) error.value = describeError(e).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <Modal open compact :title="tr('添加本地网站', 'Add local website')" :dismissable="!busy" @close="emit('close')">
    <form :id="formId" class="website-form" @submit.prevent="save">
      <label>
        <span>{{ tr('开发主机上的网址', 'URL on the development host') }}</span>
        <input
          v-model="url"
          type="url"
          class="input"
          required
          :disabled="busy"
          data-initial-focus
          placeholder="http://localhost:5173/"
        />
      </label>
      <label>
        <span>{{ tr('显示名称（可选）', 'Display name (optional)') }}</span>
        <input v-model="name" class="input" maxlength="255" :disabled="busy" />
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <button type="button" class="btn ghost" :disabled="busy" @click="emit('close')">
        {{ tr('取消', 'Cancel') }}
      </button>
      <button type="submit" :form="formId" class="btn primary" :disabled="busy || !url.trim()">
        {{ tr('添加', 'Add') }}
      </button>
    </template>
  </Modal>
</template>
<style scoped>
.website-form,
.website-form label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.website-form label {
  gap: 6px;
  color: var(--fg-muted);
  font-size: 13px;
}
.website-form .input {
  width: 100%;
  min-width: 0;
}
.website-form p {
  margin: 0;
  color: var(--err);
  overflow-wrap: anywhere;
}
</style>
