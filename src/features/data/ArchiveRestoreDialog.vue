<script setup lang="ts">
import { ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';

const props = defineProps<{
  name: string;
  preview?: { sessions: number; folders: number; atRoot: boolean; warnings: string[] };
  busy: 'preview' | 'restore' | 'status' | null;
  checking: boolean;
  inProgress: boolean;
  error: string;
}>();
const emit = defineEmits<{ close: []; preview: []; restore: [confirmTopLevel: boolean]; status: [] }>();
const acceptRoot = ref(false);
watch(
  () => props.preview,
  () => (acceptRoot.value = false),
);
</script>

<template>
  <Modal
    compact
    :open="true"
    :dismissable="busy !== 'restore'"
    :title="tr('还原归档', 'Restore archive')"
    content-class="archive-restore-dialog"
    @close="emit('close')"
  >
    <p v-if="name">
      <strong>{{ name }}</strong>
    </p>
    <template v-if="!checking">
      <p>
        {{
          tr(
            '还原不会覆盖现有会话或文件夹。成功后，服务器会自动删除这份归档。失败或提交前取消不会删除归档。',
            'Restore will not overwrite existing sessions or folders. The server removes this archive after a successful restore. Failure or cancellation before submission leaves the archive unchanged.',
          )
        }}
      </p>
      <template v-if="preview">
        <p>
          {{
            tr(
              `将还原 ${preview.sessions} 个会话、${preview.folders} 个文件夹。`,
              `Restore ${preview.sessions} session(s) and ${preview.folders} folder(s).`,
            )
          }}
        </p>
        <ul v-if="preview.warnings.length" class="restore-warnings">
          <li v-for="warning in preview.warnings" :key="warning">{{ warning }}</li>
        </ul>
        <label v-if="preview.atRoot" class="restore-root">
          <input v-model="acceptRoot" type="checkbox" :disabled="!!busy" />
          {{
            tr(
              '原上级文件夹已不存在。同意还原到会话列表顶层。',
              'The original parent folder no longer exists. Restore to the top level of the session list instead.',
            )
          }}
        </label>
      </template>
    </template>
    <p v-else-if="inProgress" role="status">{{ tr('服务器正在还原。', 'The server is restoring the archive.') }}</p>
    <p v-else-if="busy !== 'restore'" role="status">
      {{
        tr(
          '尚未确认还原结果。请查询状态，不要重新提交。',
          'The restore result has not been confirmed. Check its status rather than submitting again.',
        )
      }}
    </p>
    <p v-if="busy" class="hint" role="status">
      <Icon name="loader-circle" class="spin" />
      {{
        busy === 'preview'
          ? tr('正在读取还原预览…', 'Loading restore preview…')
          : busy === 'restore'
            ? tr('正在还原…', 'Restoring…')
            : tr('正在查询还原结果…', 'Checking restore status…')
      }}
    </p>
    <p v-if="error" class="load-error" role="alert">{{ error }}</p>
    <template #footer>
      <button class="btn ghost" :disabled="busy === 'restore'" @click="emit('close')">
        {{ checking ? tr('关闭', 'Close') : tr('取消', 'Cancel') }}
      </button>
      <button v-if="checking && busy !== 'restore'" class="btn primary" :disabled="!!busy" @click="emit('status')">
        {{ tr('查询还原结果', 'Check restore status') }}
      </button>
      <button v-else-if="!preview && !busy && error" class="btn" @click="emit('preview')">
        {{ tr('重新预览', 'Reload preview') }}
      </button>
      <button
        v-else
        class="btn primary"
        :disabled="!!busy || !preview || (preview.atRoot && !acceptRoot)"
        @click="emit('restore', acceptRoot)"
      >
        {{ preview?.atRoot ? tr('还原到顶层', 'Restore to top level') : tr('还原', 'Restore') }}
      </button>
    </template>
  </Modal>
</template>

<style scoped>
p {
  margin: 0 0 8px;
}
.restore-root {
  display: flex;
  gap: 8px;
  align-items: baseline;
}
.restore-warnings {
  margin: 8px 0;
  padding-inline-start: 20px;
}
</style>
