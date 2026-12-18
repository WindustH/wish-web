<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref, shallowRef } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
import { blobMetadata, blobUrl } from '../../../core/api/endpoints.ts';
import { describeError } from '../../../core/i18n/errorMessages.ts';
import { replyContextKey } from '../../../domain/references/context.ts';
import { SourcePages } from '../../../domain/media/sourcePages.ts';
import SourcePreview from '../../../domain/media/SourcePreview.vue';
import Modal from '../../../ui/components/Modal.vue';
import LoadingState from '../../../ui/components/LoadingState.vue';
import Icon from '../../../ui/components/Icon.vue';
import { toast } from '../../../ui/toast.ts';
import { useIsMobile } from '../../../ui/composables/useMedia.ts';
import type { DocumentFile } from './tree.ts';

const props = defineProps<{ session: string; blobId?: string; doc?: DocumentFile }>();
defineEmits<{ close: [] }>();
const mobile = useIsMobile();
const preview = ref<InstanceType<typeof SourcePreview>>();
const toolbar = ref<HTMLElement>();
async function copy() {
  if (await preview.value?.copyAll()) toast(tr('已复制', 'Copied'));
}
const pages = shallowRef<SourcePages>();
const text = ref('');
const error = ref('');
const request = new AbortController();
// A standalone exploration has no file reference to quote.
if (!props.blobId) provide(replyContextKey, undefined);
function failed(cause: unknown) {
  if (!request.signal.aborted) error.value = describeError(cause).message;
}
onBeforeUnmount(() => request.abort());
onMounted(async () => {
  if (!props.blobId) {
    if (props.doc) text.value = JSON.stringify(props.doc, null, 2);
    return;
  }
  // Read the saved file on demand, not the editor response or a stale byte count.
  const reference = `${props.session}/${props.blobId}`;
  try {
    const info = await blobMetadata(reference, { signal: request.signal });
    const source = new SourcePages(blobUrl(reference), info.byte_count, info.version, request.signal);
    await source.next();
    if (!request.signal.aborted) pages.value = source;
  } catch (cause) {
    failed(cause);
  }
});
</script>
<template>
  <Modal
    open
    wide
    :sheet="mobile"
    :title="tr('原始 JSON', 'Raw JSON')"
    content-class="elicit-source"
    body-scroll="content"
    @close="$emit('close')"
  >
    <template #actions>
      <div ref="toolbar" class="json-tools">
        <button
          class="btn ghost icon-only"
          :disabled="!preview"
          :aria-label="tr('复制全文', 'Copy all text')"
          @click="copy"
        >
          <Icon name="copy" />
        </button>
      </div>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <SourcePreview
      v-else-if="pages || text"
      ref="preview"
      :toolbar="toolbar"
      class="modal-scroll-region"
      :session="session"
      :blob="blobId ?? ''"
      name="document.elicit.json"
      mime="application/json"
      :text="text"
      :pages="pages"
      :scroll="0"
      @error="failed"
    />
    <LoadingState v-else :label="tr('正在读取…', 'Loading…')" />
  </Modal>
</template>
<style>
.modal-card.elicit-source {
  height: min(80dvh, 48rem);
}
.elicit-source > .modal-body.content-scroll {
  padding: 0;
}
</style>
