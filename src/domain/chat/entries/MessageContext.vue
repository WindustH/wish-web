<script setup lang="ts">
// Right-click, a long press or the context-menu key on a message opens its menu: copy the text, or
// save the image. On a touch screen a long press on the words selects them instead (TouchSelection),
// and one on the blank of the message opens the menu. A right click on a selection acts on what was
// selected.
import { computed, inject, ref, watch } from 'vue';
import { replyContextKey } from '../../references/context.ts';
import { copyMessageSelection, messageSelection } from '../messageSelection.ts';
import { replyReferenceId, type ReplyReference } from '../../../core/replyReferences.ts';
import { apiFetch } from '../../../core/api/client.ts';
import Menu from '../../../ui/components/Menu.vue';
import type { MenuItem } from '../../../ui/menuTypes.ts';
import { toast } from '../../../ui/toast.ts';
import { describeError } from '../../../core/i18n/errorMessages.ts';
import { tr } from '../../../core/i18n/tr.ts';
import { copyText } from '../../../ui/clipboard.ts';
import { saveBlob } from '../../../ui/download.ts';

const props = defineProps<{
  text: string;
  kind: 'user' | 'assistant';
  seq?: number;
  image?: { src: string; filename?: string };
}>();
const hasMenu = computed(() => !!props.image || !!props.text.trim() || props.seq !== undefined);
const replies = inject(replyContextKey, undefined);
const pressedSequence = ref<number>();
const bookmarkSequence = computed(() => pressedSequence.value ?? props.seq);
watch(
  () => props.seq,
  () => {
    pressedSequence.value = undefined;
  },
);
function captureMessage(event: Event) {
  pressedSequence.value = undefined;
  const root = event.currentTarget as HTMLElement;
  const anchor = (event.target as Element | null)?.closest<HTMLElement>('[data-seq]');
  const seq = Number(anchor?.dataset.seq);
  if (anchor && root.contains(anchor) && Number.isSafeInteger(seq) && seq >= 0) pressedSequence.value = seq;
}
const savingBookmark = ref(false);
const items = computed<MenuItem[]>(() => [
  ...(props.image
    ? [{ key: 'save', icon: 'download', label: tr('保存图片', 'Save image') }]
    : props.text.trim()
      ? [{ key: 'copy', icon: 'copy', label: tr('复制消息', 'Copy message') }]
      : []),
  ...(replies?.bookmark && bookmarkSequence.value !== undefined
    ? [
        {
          key: 'bookmark-message',
          icon: 'bookmark',
          label: tr('添加书签', 'Add bookmark'),
          disabled: savingBookmark.value,
        },
      ]
    : []),
]);
let selectedReferences: ReplyReference[] = [];
const canReply = ref(false);
const selectionItems = computed<MenuItem[]>(() => [
  { key: 'copy-selection', icon: 'copy', label: tr('复制', 'Copy') },
  ...(replies && canReply.value ? [{ key: 'reply', icon: 'quote', label: tr('引用', 'Quote') }] : []),
  ...(replies?.sideQuestion && canReply.value
    ? [{ key: 'side-question', icon: 'side-question', label: tr('临时对话', 'Side chat') }]
    : []),
  ...(replies?.bookmark && canReply.value
    ? [
        {
          key: 'bookmark-selection',
          icon: 'bookmark',
          label: tr('添加书签', 'Bookmark'),
          disabled: savingBookmark.value,
        },
      ]
    : []),
]);
function captureSelection(range: Range, root: Element, fallback: string) {
  const { text, excerpts } = messageSelection(range, root, fallback);
  selectedReferences = replies
    ? excerpts.map((excerpt) => ({
        ...excerpt,
        id: replyReferenceId(),
        session: replies.session.value,
        source: `message_${excerpt.seq}`,
        label: excerpt.text.replace(/\s+/g, ' ').slice(0, 70),
      }))
    : [];
  canReply.value = selectedReferences.length > 0;
  return text;
}
async function choose(key: string, selection?: string) {
  if (key === 'bookmark-message' || key === 'bookmark-selection') {
    if (savingBookmark.value || !replies?.bookmark) return;
    const targets =
      key === 'bookmark-message' && bookmarkSequence.value !== undefined
        ? [{ seq: bookmarkSequence.value }]
        : selectedReferences
            .filter((reference) => reference.seq !== undefined)
            .map(({ seq, block, start, end }) => ({ seq: seq!, block, start, end }));
    const session = replies.session.value;
    if (key === 'bookmark-selection' && selectedReferences.some((r) => r.session !== session)) return;
    savingBookmark.value = true;
    try {
      for (const target of targets) {
        if (replies.session.value !== session) return;
        await replies.bookmark(target);
      }
      if (targets.length) toast(tr('已添加到库的书签中', 'Added to Library bookmarks'));
    } catch (cause) {
      toast(describeError(cause).message, { tone: 'error' });
    } finally {
      savingBookmark.value = false;
    }
  } else if (key === 'side-question') {
    if (!selection?.trim() || selectedReferences.some((r) => r.session !== replies?.session.value)) return;
    replies?.sideQuestion?.(selection);
    window.getSelection()?.removeAllRanges();
  } else if (key === 'reply') {
    if (!selectedReferences.length) return;
    await replies?.add(selectedReferences.length === 1 ? selectedReferences[0] : selectedReferences);
  } else if (key === 'copy-selection') void copyText(selection ?? '');
  else void (key === 'save' ? saveImage() : copyMessage());
}

async function saveImage() {
  if (!props.image) return;
  try {
    const response = await apiFetch(props.image.src);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    const ext =
      (
        {
          'image/jpeg': 'jpg',
          'image/gif': 'gif',
          'image/webp': 'webp',
          'image/avif': 'avif',
          'image/svg+xml': 'svg',
        } as Record<string, string>
      )[blob.type] || 'png';
    const filename = props.image.filename?.replace(/[\\/]/g, '_') || `image.${ext}`;
    saveBlob(blob, filename);
  } catch (error) {
    toast(tr('保存图片失败：', 'Could not save image: ') + String(error), { tone: 'error' });
  }
}

const copyMessage = () => copyText(props.text);
</script>

<template>
  <Menu
    context
    selects-text
    :items="items"
    :selection-items="selectionItems"
    :selection-text="captureSelection"
    :disabled="!hasMenu"
    :within="kind === 'user' ? '.bubble' : '.body'"
    @select="choose"
  >
    <div
      class="message-context"
      data-workspace-focus
      :class="kind"
      :tabindex="hasMenu ? 0 : undefined"
      @copy="copyMessageSelection"
      @contextmenu.capture="captureMessage"
      @pointerdown.capture="captureMessage"
    >
      <slot />
    </div>
  </Menu>
</template>

<style scoped>
.message-context {
  width: 100%;
  outline: none;
}
</style>
