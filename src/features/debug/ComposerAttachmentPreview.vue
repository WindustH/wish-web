<script setup lang="ts">
import { ref } from 'vue';
import InlineMessageEditor from '../../domain/chat/InlineMessageEditor.vue';
import Icon from '../../ui/components/Icon.vue';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{ count: number; mixed?: boolean }>();
import type { AttachmentInput } from '../../core/attachments.ts';
const items = ref<AttachmentInput[]>(
  Array.from({ length: props.count }, (_, index) => ({
    kind: props.mixed && index % 2 ? 'file' : 'image',
    name: props.mixed && index % 2 ? `notes-${index + 1}.txt` : `image-${index + 1}.svg`,
    placeholder: `<file-${(index + 1).toString(16).padStart(64, '0')}>`,
    mime: 'text/plain',
    bytes: new ArrayBuffer(0),
  })),
);
const text = ref(items.value.map((i) => i.placeholder).join(''));
</script>
<template>
  <div class="attachment-composer-sample">
    <div class="sample-toolbar"><Icon name="image" /><Icon name="paperclip" /><span>BTW</span></div>
    <div class="sample-editor">
      <InlineMessageEditor
        v-model:text="text"
        scope="preview"
        :attachments="items"
        :placeholder="tr('输入消息…', 'Write a message…')"
        label="Preview"
      /><Icon name="send" />
    </div>
  </div>
</template>
<style scoped>
.attachment-composer-sample {
  position: relative;
  padding: 14px 16px;
  border: 1px solid var(--line-strong);
  border-radius: 18px;
  background: var(--bg-raised);
}
.sample-toolbar,
.sample-editor {
  display: flex;
  align-items: center;
  gap: 20px;
  color: var(--fg-subtle);
}
.sample-toolbar {
  font-size: 12px;
  font-weight: 600;
}
.sample-editor {
  justify-content: space-between;
  margin-top: 20px;
}
</style>
