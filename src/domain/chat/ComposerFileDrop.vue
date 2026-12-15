<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';

const props = defineProps<{ target: HTMLElement | null }>();
const emit = defineEmits<{ files: [files: File[]] }>();
const hovering = ref(false);
let entered: EventTarget | null = null;
let expiry: ReturnType<typeof setTimeout> | undefined;
function reset() {
  clearTimeout(expiry);
  entered = null;
  hovering.value = false;
}
function leave(event: DragEvent) {
  // The new child gets dragenter before the old child gets dragleave.
  if (event.target === entered) reset();
}
function transfer(event: DragEvent) {
  const data = event.dataTransfer;
  const target = event.target;
  if (event.type === 'drop') reset();
  // Files are protected until drop. Leave ordinary text, links and Wish's
  // internal list drags alone, as well as native file inputs.
  if (
    !data?.types.includes('Files') ||
    event.defaultPrevented ||
    (target instanceof HTMLInputElement && target.type === 'file')
  )
    return;
  const inside = target instanceof Node && props.target?.contains(target);
  // Missing the pane must not navigate away from the draft to a local file.
  event.preventDefault();
  if (event.type !== 'drop') {
    // A cancelled OS drag can end without dragleave or dragend. Dragover
    // repeats while a file is held over the page, even over a stationary target.
    clearTimeout(expiry);
    if (inside) expiry = setTimeout(reset, 1500);
    entered = inside ? target : null;
    hovering.value = !!inside;
    data.dropEffect = inside ? 'copy' : 'none';
    return;
  }
  if (!inside) return;

  // Copy File handles synchronously. A directory can masquerade as an empty
  // file; never traverse it or include its contents implicitly.
  const items = Array.from(data.items).filter((item) => item.kind === 'file');
  const files = Array.from(data.files).filter((_, index) => !items[index]?.webkitGetAsEntry?.()?.isDirectory);
  if (files.length < data.files.length) {
    toast(tr('已跳过文件夹，请拖入单个或多个文件。', 'Folders were skipped. Drop one or more files instead.'), {
      tone: 'warning',
    });
  }
  if (files.length) emit('files', files);
}

const controller = new AbortController();
onMounted(() => {
  const { signal } = controller;
  window.addEventListener('dragenter', transfer, { signal });
  window.addEventListener('dragover', transfer, { signal });
  window.addEventListener('dragleave', leave, { signal });
  window.addEventListener('drop', transfer, { signal });
  window.addEventListener('dragend', reset, { signal });
  window.addEventListener('blur', reset, { signal });
});
onBeforeUnmount(() => {
  clearTimeout(expiry);
  controller.abort();
});
</script>

<template>
  <Teleport v-if="hovering && target" :to="target">
    <div class="composer-file-drop" role="status">
      <span><Icon name="paperclip" :size="20" />{{ tr('松开以添加附件', 'Drop to attach files') }}</span>
    </div>
  </Teleport>
</template>

<style scoped>
.composer-file-drop {
  position: absolute;
  inset: 10px;
  z-index: 20;
  pointer-events: none;
  display: grid;
  place-items: center;
  border: 2px dashed var(--accent);
  border-radius: 16px;
  background: color-mix(in srgb, var(--bg) 78%, transparent);
}
.composer-file-drop span {
  display: inline-flex;
  gap: 9px;
  align-items: center;
  padding: 12px 18px;
  border-radius: 14px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 15px;
  font-weight: 600;
}
</style>
