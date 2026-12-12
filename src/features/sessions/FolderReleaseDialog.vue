<script setup lang="ts">
import { onMounted, onScopeDispose, ref } from 'vue';
import { useRouter } from 'vue-router';
import { folderPreview, releaseFolder, type FolderPreview } from '../../core/api/endpoints.ts';
import { getConnectionScope, isApiError } from '../../core/api/client.ts';
import { bus } from '../../core/bus.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { sessions } from '../../core/state/sessionsSlice.ts';
import { fmtBytes } from '../../core/util/fmt.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import Modal from '../../ui/components/Modal.vue';
import { toast } from '../../ui/toast.ts';
import { finalizeRemovedSession } from './sessionActions.ts';

const props = defineProps<{ target: { id: string; name: string }; archive: boolean }>();
const emit = defineEmits<{ close: [] }>();
const archiving = ref(props.archive),
  busy = ref(false),
  preview = ref<FolderPreview>(),
  error = ref('');
const router = useRouter(),
  mobile = useIsMobile();
const scope = getConnectionScope(),
  controller = new AbortController();
onScopeDispose(() => controller.abort());

async function loadPreview() {
  preview.value = undefined;
  try {
    preview.value = await folderPreview(props.target.id, { signal: controller.signal });
  } catch (cause) {
    if (!controller.signal.aborted) error.value = describeError(cause).message;
  }
}
onMounted(loadPreview);

async function submit() {
  if (!preview.value || busy.value || scope !== getConnectionScope()) return;
  busy.value = true;
  error.value = '';
  try {
    const result = await releaseFolder(props.target.id, preview.value.revision, archiving.value);
    if (scope !== getConnectionScope()) return;
    const leave = result.session_ids.includes(String(router.currentRoute.value.params.id));
    for (const id of result.session_ids) finalizeRemovedSession(id);
    sessions.dropRow(props.target.id);
    void sessions.refresh();
    if (result.archive) {
      bus.emit('archives.changed');
      const count = result.session_ids.length,
        folders = result.subfolders,
        size = fmtBytes(result.archive.archive_bytes);
      toast(
        tr(
          `已归档「${props.target.name}」：${folders} 个子文件夹、${count} 个会话（${size}）`,
          `Archived “${props.target.name}” · ${folders} subfolders, ${count} sessions (${size})`,
        ),
      );
    }
    if (leave) await router.replace({ name: mobile.value ? 'sessions' : 'new-chat' });
    emit('close');
  } catch (cause) {
    if (scope === getConnectionScope()) {
      error.value = describeError(cause).message;
      preview.value = undefined;
      if (isApiError(cause, 'folder.contents_changed', 409)) await loadPreview();
    }
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <Modal
    compact
    :open="true"
    :dismissable="!busy"
    :title="archiving ? tr('归档文件夹', 'Archive folder') : tr('删除文件夹', 'Delete folder')"
    @close="emit('close')"
  >
    <strong>{{ target.name }}</strong>
    <p>
      {{
        archiving
          ? tr(
              '将整个目录结构以及所有会话的历史、附件、命令输出和自动分配的工作区保存到「存储 → 已归档」，然后从会话列表移除。',
              'Save the folder tree and all session history, attachments, command output and automatic workspaces to Storage → Archived, then remove it from the session list.',
            )
          : tr(
              '将永久删除此文件夹及其所有子文件夹和会话，包括历史、附件、命令输出和自动分配的工作区。此操作无法撤销。',
              'Permanently delete this folder, all nested folders and sessions, including history, attachments, command output and automatic workspaces. This cannot be undone.',
            )
      }}
    </p>
    <p v-if="preview">
      {{
        tr(
          `包含 ${preview.subfolders} 个子文件夹、${preview.sessions} 个会话。`,
          `Contains ${preview.subfolders} subfolders and ${preview.sessions} sessions.`,
        )
      }}
    </p>
    <p v-else-if="!error" role="status">{{ tr('正在统计文件夹内容…', 'Counting folder contents…') }}</p>
    <p v-if="error" role="alert" class="load-error">{{ error }}</p>
    <template #footer>
      <button v-if="!archiving" class="btn ghost" :disabled="busy" @click="archiving = true">
        {{ tr('改为归档', 'Archive instead') }}
      </button>
      <button class="btn ghost" :disabled="busy" @click="emit('close')">{{ tr('取消', 'Cancel') }}</button>
      <button
        v-if="error && !preview"
        class="btn"
        :disabled="busy"
        @click="
          error = '';
          loadPreview();
        "
      >
        {{ tr('重新读取', 'Reload') }}
      </button>
      <button class="btn" :class="archiving ? 'primary' : 'danger solid'" :disabled="busy || !preview" @click="submit">
        {{ busy ? tr('处理中…', 'Working…') : archiving ? tr('归档', 'Archive') : tr('删除', 'Delete') }}
      </button>
    </template>
  </Modal>
</template>
