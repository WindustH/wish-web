<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import Modal from '../../ui/components/Modal.vue';

defineProps<{ open: boolean; count: number }>();
const emit = defineEmits<{ close: []; confirm: [] }>();
</script>

<template>
  <Modal compact :open="open" :title="tr('关闭全部标签页？', 'Close all tabs?')" @close="emit('close')">
    <p>
      {{
        tr(
          `将关闭当前侧栏的 ${count} 个标签页。不会删除文件或会话。`,
          `This will close ${count} sidebar ${count === 1 ? 'tab' : 'tabs'}. Files and sessions will not be deleted.`,
        )
      }}
    </p>
    <template #footer>
      <button type="button" class="btn ghost cancel-close-tabs" @click="emit('close')">
        {{ tr('取消', 'Cancel') }}
      </button>
      <button type="button" class="btn danger solid confirm-close-tabs" @click="emit('confirm')">
        {{ tr('全部关闭', 'Close all') }}
      </button>
    </template>
  </Modal>
</template>
