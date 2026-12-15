<script setup lang="ts">
import { useKeyboardScope } from '../../ui/composables/useKeyboardScope.ts';
import { ref, watch, onBeforeUnmount, nextTick } from 'vue';
import { attachmentPreview } from '../../ui/attachmentPreview.ts';
import { apiFetch } from '../../core/api/client.ts';
import AudioClip from './AudioClip.vue';
import BubbleSurface from '../../ui/components/BubbleSurface.vue';
import { tr } from '../../core/i18n/tr.ts';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
useBackLayer(
  () => !!attachmentPreview.value,
  () => {
    attachmentPreview.value = null;
  },
  () => 80,
);
const panel = ref<HTMLElement | null>(null);
const position = ref<Record<string, string>>({});
const side = ref('above');
const title = ref('');
let frame = 0;
let observer: ResizeObserver | undefined;
function schedule() {
  if (!frame) frame = requestAnimationFrame(place);
}
function place() {
  frame = 0;
  const anchor = attachmentPreview.value?.anchor;
  if (!anchor || !panel.value) return;
  if (!anchor.isConnected) {
    attachmentPreview.value = null;
    return;
  }
  const viewport = window.visualViewport;
  const leftEdge = (viewport?.offsetLeft ?? 0) + 12;
  const topEdge = (viewport?.offsetTop ?? 0) + 12;
  const rightEdge = leftEdge + (viewport?.width ?? innerWidth) - 24;
  const bottomEdge = topEdge + (viewport?.height ?? innerHeight) - 24;
  const box = anchor.getBoundingClientRect();
  if (box.bottom < topEdge || box.top > bottomEdge) {
    attachmentPreview.value = null;
    return;
  }
  const above = box.top - topEdge - 12,
    below = bottomEdge - box.bottom - 12;
  side.value = above >= below ? 'above' : 'below';
  const available = Math.max(60, Math.max(above, below));
  panel.value.style.maxWidth = `${Math.min(600, rightEdge - leftEdge)}px`;
  panel.value.style.maxHeight = `${available}px`;
  // Offset sizes ignore the opening animation's transform.
  const width = panel.value.offsetWidth,
    height = panel.value.offsetHeight;
  const center = box.left + box.width / 2;
  const left = Math.max(leftEdge, Math.min(center - width / 2, rightEdge - width));
  const arrow = Math.max(16, Math.min(center - left, width - 16));
  position.value = {
    left: `${left}px`,
    top: `${side.value === 'above' ? box.top - 12 - height : box.bottom + 12}px`,
    maxWidth: `${Math.min(600, rightEdge - leftEdge)}px`,
    maxHeight: `${available}px`,
    '--arrow-x': `${arrow}px`,
    '--preview-origin': `${arrow}px ${side.value === 'above' ? '100%' : '0%'}`,
    '--preview-shift': side.value === 'above' ? '8px' : '-8px',
    '--preview-scale': `${Math.max(0.45, Math.min(0.9, box.width / Math.max(width, 1)))}`,
  };
}
function outside(event: PointerEvent) {
  const target = event.target as Node;
  if (!panel.value?.contains(target) && !attachmentPreview.value?.anchor?.contains(target))
    attachmentPreview.value = null;
}
useKeyboardScope(panel, (event) => {
  if (event.key !== 'Escape' || !attachmentPreview.value) return false;
  const anchor = attachmentPreview.value.anchor;
  attachmentPreview.value = null;
  anchor?.focus({ preventScroll: true });
  return true;
});
function untrack() {
  cancelAnimationFrame(frame);
  frame = 0;
  observer?.disconnect();
  document.removeEventListener('pointerdown', outside, true);
  window.removeEventListener('resize', schedule);
  window.removeEventListener('scroll', schedule, true);
  window.visualViewport?.removeEventListener('resize', schedule);
  window.visualViewport?.removeEventListener('scroll', schedule);
}
watch(attachmentPreview, async (item) => {
  untrack();
  if (!item) return;
  title.value = item.name || tr('文本预览', 'Text preview');
  await nextTick();
  if (attachmentPreview.value !== item) return;
  place();
  observer = new ResizeObserver(schedule);
  if (panel.value) observer.observe(panel.value);
  if (item.anchor) observer.observe(item.anchor);
  document.addEventListener('pointerdown', outside, true);
  panel.value?.focus({ preventScroll: true });
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', schedule, true);
  window.visualViewport?.addEventListener('resize', schedule);
  window.visualViewport?.addEventListener('scroll', schedule);
});
const text = ref('');
const loading = ref(false);
const error = ref('');
let controller: AbortController | undefined;
function dispose() {
  controller?.abort();
}
watch(attachmentPreview, async (item) => {
  if (!item) {
    controller?.abort();
    return;
  }
  dispose();
  text.value = '';
  error.value = '';
  loading.value = false;
  if (item.audioReference || (item.localUrl && item.mime?.startsWith('audio/'))) return;
  const request = new AbortController();
  controller = request;
  loading.value = true;
  try {
    let bytes = item.bytes;
    if (!bytes) {
      if (item.size !== undefined && item.size > 256 * 1024)
        throw new Error(tr('文件较大，请在库中预览。', 'Open this large file in the Library to preview it.'));
      const response = await apiFetch(item.url || item.localUrl || '', { signal: request.signal });
      if (!response.ok)
        throw new Error(tr(`无法读取附件（${response.status}）`, `Could not read the attachment (${response.status})`));
      bytes = await response.arrayBuffer();
    }
    if (request.signal.aborted) return;
    let decoded: string;
    try {
      decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (/[\u0000-\u0008\u000e-\u001f]/.test(decoded)) throw new Error();
    } catch {
      throw new Error(
        tr('暂不支持预览此文件，目前支持 UTF-8 文本。', 'This file cannot be previewed; only UTF-8 text can for now.'),
      );
    }
    text.value = decoded;
  } catch (cause) {
    if (!request.signal.aborted)
      error.value = (cause as Error).message || tr('预览加载失败', 'Could not load the preview');
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
});
onBeforeUnmount(() => {
  untrack();
  dispose();
});
</script>
<template>
  <Teleport to="body">
    <Transition name="attachment-pop" @after-leave="dispose">
      <section
        v-if="attachmentPreview"
        ref="panel"
        tabindex="-1"
        data-keyboard-boundary
        id="attachment-preview"
        class="attachment-preview-pop popup-palette"
        :class="side"
        :style="position"
        role="dialog"
        aria-labelledby="attachment-preview-title"
      >
        <BubbleSurface
          :side="side === 'above' ? 'bottom' : 'top'"
          :tail-x="parseFloat(position['--arrow-x'] || '24')"
        />
        <header id="attachment-preview-title">{{ title }}</header>
        <div class="attachment-preview-content">
          <AudioClip
            v-if="
              attachmentPreview.audioReference ||
              (attachmentPreview.localUrl && attachmentPreview.mime?.startsWith('audio/'))
            "
            :key="attachmentPreview.audioReference || attachmentPreview.localUrl"
            :reference="attachmentPreview.audioReference"
            :local="attachmentPreview.audioReference ? undefined : attachmentPreview.localUrl"
            :name="title"
          />
          <p v-else-if="loading" role="status">{{ tr('正在加载…', 'Loading…') }}</p>
          <p v-else-if="error" role="alert">{{ error }}</p>
          <div v-else-if="attachmentPreview.pastedText && attachmentPreview.editText" class="pasted-text-editor">
            <pre aria-hidden="true">{{ text + '\n' }}</pre>
            <textarea
              :value="text"
              :aria-label="title"
              spellcheck="false"
              @input="
                text = ($event.target as HTMLTextAreaElement).value;
                attachmentPreview?.editText?.(text);
                schedule();
              "
            />
          </div>
          <pre v-else>{{ text }}</pre>
        </div>
      </section>
    </Transition>
  </Teleport>
</template>
<style scoped>
.attachment-preview-pop {
  --bubble-surface: var(--bg-overlay);
  position: fixed;
  z-index: 80;
  display: flex;
  flex-direction: column;
  width: max-content;
  max-width: min(600px, calc(100vw - 24px));
  max-height: 70dvh;
  box-sizing: border-box;
  padding-block: 14px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--popover-radius);
  isolation: isolate;
  transform-origin: var(--preview-origin);
}
.attachment-preview-pop header,
.attachment-preview-content {
  padding-inline: 16px;
}
.attachment-preview-pop header {
  flex: none;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
.attachment-preview-content {
  min-height: 0;
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
}
.attachment-preview-content .audio-clip {
  width: min(300px, calc(100vw - 64px));
}
.attachment-preview-content pre {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: var(--mono);
  font-size: calc(14px * var(--mono-scale));
  line-height: 1.65;
}
.pasted-text-editor {
  display: grid;
  min-width: min(260px, calc(100vw - 58px));
}
.pasted-text-editor pre,
.pasted-text-editor textarea {
  grid-area: 1/1;
  box-sizing: border-box;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: var(--mono);
  font-size: calc(14px * var(--mono-scale));
  line-height: 1.65;
  padding: 0;
  margin: 0;
  border: 0;
}
.pasted-text-editor pre {
  visibility: hidden;
  pointer-events: none;
  min-height: 3.3em;
}
.pasted-text-editor textarea {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  resize: none;
  overflow: hidden;
  background: transparent;
  color: inherit;
  outline: none;
  border-radius: 0;
}
.attachment-preview-content p {
  margin: 0;
  color: var(--fg-muted);
}
.attachment-pop-enter-active,
.attachment-pop-leave-active {
  transition:
    transform 180ms var(--ease-out),
    opacity 180ms var(--ease-out);
}
.attachment-pop-enter-from,
.attachment-pop-leave-to {
  opacity: 0;
  transform: translateY(var(--preview-shift)) scale(var(--preview-scale));
}
@media (prefers-reduced-motion: reduce) {
  .attachment-pop-enter-active,
  .attachment-pop-leave-active {
    transition: opacity var(--dur-reduced) var(--ease-out);
  }
  .attachment-pop-enter-from,
  .attachment-pop-leave-to {
    transform: none;
  }
}
</style>
