<script setup lang="ts">
import { computed, ref, watch, type ObjectDirective } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { isWrapped, setWrapped } from '../codeWrapState.ts';
import { i18n } from '../../core/i18n/index.ts';
import { watchImageHeader } from '../imageHeader.ts';
import { frameSize, rememberImage } from '../imageFrame.ts';
import { createMarkdownBlocks } from '../markdown.ts';
import { registerMarkdownSource } from '../markdownSelection.ts';
import { toast } from '../toast.ts';
import { copyText } from '../clipboard.ts';

const props = defineProps<{ text: string; streaming?: boolean; plainFileMentions?: boolean }>();
const emit = defineEmits<{ linkClick: [anchor: HTMLAnchorElement, event: MouseEvent] }>();
const root = ref<HTMLElement>();
const renderBlocks = computed(() => createMarkdownBlocks(props.plainFileMentions));
const blocks = computed(() =>
  renderBlocks.value(props.text, i18n.t('common.copy'), props.streaming, tr('代码自动折行', 'Wrap code lines')),
);
watch([root, () => props.text, blocks], ([el, source, rendered]) => {
  if (el) registerMarkdownSource(el, source, rendered);
});
function imageState(event: Event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement) || !img.parentElement?.classList.contains('markdown-image')) return;
  probes.get(img)?.();
  probes.delete(img);
  if (event.type === 'load') {
    rememberImage(img.src, img);
    img.parentElement.classList.add('image-ready');
  } else {
    img.parentElement.classList.add('image-unavailable');
    img.parentElement.dataset.errorLabel = img.alt || tr('图片加载失败', 'Image unavailable');
  }
}
function showWrap(block: HTMLElement, button: HTMLElement, enabled: boolean) {
  block.classList.toggle('wrapped', enabled);
  button.setAttribute('aria-pressed', String(enabled));
}
// A growing fence changes its content key. Keep the last DOM node only for a
// wrapped streaming fence so its next append can inherit the choice. Never scan
// other blocks or retain prior versions of the document.
const liveFences = new WeakMap<HTMLElement, Map<number, HTMLElement>>();
function rememberLive(host: HTMLElement, index: number, fence: HTMLElement, enabled: boolean) {
  if (!props.streaming || !enabled) {
    liveFences.get(host)?.delete(index);
    return;
  }
  let entries = liveFences.get(host);
  if (!entries) liveFences.set(host, (entries = new Map()));
  entries.set(index, fence);
}
const probes = new WeakMap<HTMLImageElement, () => void>();
function releaseProbes(el: HTMLElement) {
  for (const img of el.querySelectorAll<HTMLImageElement>('.image-header-probe')) {
    probes.get(img)?.();
    probes.delete(img);
  }
}
function initBlock(el: HTMLElement) {
  const previous = liveFences.get(el);
  liveFences.delete(el);
  let index = 0;
  for (const node of el.querySelectorAll<HTMLElement>('.markdown-image > img, .code-block[data-code-key]')) {
    if (node instanceof HTMLImageElement) {
      const size = frameSize(node.src);
      node.parentElement!.classList.toggle('image-size-known', !!size['--image-ratio']);
      if (!size['--image-ratio'] && !node.complete) {
        probes.set(
          node,
          watchImageHeader(node, ([w, h]) => {
            node.parentElement?.style.setProperty('--image-paint-ratio', String(w / h));
            node.parentElement?.classList.add('image-size-known');
          }),
        );
      }
      for (const [name, value] of Object.entries(size)) node.parentElement!.style.setProperty(name, value!);
      continue;
    }
    const key = node.dataset.codeKey!;
    const old = previous?.get(index);
    if (old && old.dataset.codeKey !== key && isWrapped(old.dataset.codeKey!)) {
      // markdown-it terminates even an unfinished final line with a newline.
      const prefix = old.querySelector('pre code')!.textContent.replace(/\n$/, '');
      const current = node.querySelector('pre code')!.textContent;
      // A partial closing delimiter is rendered as code until its final character arrives.
      if (
        current.startsWith(prefix) ||
        (prefix.startsWith(current) && /^ {0,3}(?:`+|~+)[ \t]*$/.test(prefix.slice(current.length)))
      ) {
        // Transfer before insertion so a full FIFO won't evict an unrelated fence.
        if (!old.isConnected) setWrapped(old.dataset.codeKey!, false);
        setWrapped(key, true);
      }
    }
    if (isWrapped(key)) {
      showWrap(node, node.querySelector('[data-code-wrap]')!, true);
      rememberLive(el, index, node, true);
    }
    index++;
  }
}
const vBlock: ObjectDirective<HTMLElement, string> = {
  mounted: initBlock,
  beforeUnmount: releaseProbes,
  beforeUpdate(el, binding) {
    if (binding.value !== binding.oldValue) releaseProbes(el);
  },
  updated(el, binding) {
    if (binding.value !== binding.oldValue) initBlock(el);
  },
};
async function handleClick(event: MouseEvent) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest<HTMLAnchorElement>('a');
  if (anchor && root.value?.contains(anchor)) {
    emit('linkClick', anchor, event);
    return;
  }
  const wrap = target.closest<HTMLElement>('button.code-wrap');
  if (wrap) {
    const fence = wrap.closest<HTMLElement>('.code-block[data-code-key]')!;
    const enabled = !fence.classList.contains('wrapped');
    setWrapped(fence.dataset.codeKey!, enabled);
    showWrap(fence, wrap, enabled);
    if (props.streaming) {
      const host = fence.closest<HTMLElement>('.markdown-block')!;
      const index =
        host.firstElementChild === fence ? 0 : Array.from(host.querySelectorAll('.code-block')).indexOf(fence);
      rememberLive(host, index, fence, enabled);
    }
    return;
  }
  const button = target.closest<HTMLButtonElement>('button.code-copy');
  if (!button) return;
  const code = button.closest('.code-block')!.querySelector('pre code')!;
  if (await copyText(code.textContent ?? '')) toast(i18n.t('common.codeCopied'));
}
</script>

<template>
  <div ref="root" class="markdown" @load.capture="imageState" @error.capture="imageState" @click="handleClick">
    <div
      v-for="block in blocks"
      :key="block.key"
      class="markdown-block"
      :data-source-key="block.key"
      :data-source-start="block.start"
      :data-source-end="block.end"
      v-block="block.html"
      v-html="block.html"
    />
  </div>
</template>

<style scoped>
.markdown-block {
  display: contents;
}
.markdown :deep(.file-mention) {
  display: inline;
  padding: 2px 5px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--bg-raised);
  color: var(--accent);
  text-decoration: none;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  overflow-wrap: anywhere;
  cursor: pointer;
}
/* Code-formatted filenames share the link's surface instead of nesting a second chip. */
.markdown :deep(.file-mention code) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: none;
  color: inherit;
  line-height: inherit;
}
@media (hover: hover) {
  .markdown :deep(.file-mention:hover) {
    background: var(--bg-hover);
    text-decoration: none;
  }
}
.markdown :deep(.file-mention .icon) {
  display: inline-block;
  width: 1em;
  height: 1em;
  margin-right: 0.3em;
  vertical-align: -0.15em;
}
.markdown :deep(.file-mention[aria-busy='true']) {
  opacity: 0.6;
  cursor: progress;
}
</style>
