<script setup lang="ts">
// Deleting several sessions at once, after asking. Confirmation closes immediately and
// rows leave every list optimistically; any session the server refuses reappears with a notice.
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { fmtBytes } from '../../core/util/fmt.ts';
import { tr } from '../../core/i18n/tr.ts';
import Modal from '../../ui/components/Modal.vue';
import { groupLabel, deleteGroupHint, type GroupTarget } from './sessionPackages.ts';
import { deleteSessions } from './sessionActions.ts';

const props = defineProps<{
  targets: (GroupTarget & { id: string; name: string; running?: boolean; phase?: string })[];
  // What they keep, when the caller knows it.
  bytes?: number;
}>();
const emit = defineEmits<{ close: []; deleted: []; archive: [] }>();
const route = useRoute();
const router = useRouter();

const childCount = computed(() => props.targets.reduce((n, t) => n + (t.children?.total ?? 0), 0));
function remove() {
  if (childCount.value) return;
  const targets = [...props.targets];
  if (targets.some((item) => route.params.id === item.id)) void router.push('/sessions');
  void deleteSessions(targets);
  emit('deleted');
}
const title = computed(() =>
  tr(
    `删除 ${props.targets.length} 个会话？`,
    `Delete ${props.targets.length} session${props.targets.length === 1 ? '' : 's'}?`,
  ),
);
</script>

<template>
  <Modal compact :open="true" :title="title" @close="emit('close')">
    <p v-if="childCount">{{ deleteGroupHint(childCount) }}</p>
    <p v-else>
      {{
        bytes != null
          ? tr(
              `这些会话连同历史、附件和命令输出会被永久删除（共 ${fmtBytes(bytes)}），无法恢复。`,
              `These sessions and their history, attachments and command output (${fmtBytes(bytes)}) are deleted for good. This cannot be undone.`,
            )
          : tr(
              '这些会话连同历史、附件和命令输出会被永久删除，无法恢复。',
              'These sessions and their history, attachments and command output are deleted for good. This cannot be undone.',
            )
      }}
    </p>
    <template #footer>
      <button class="btn ghost" @click="emit('archive')">
        {{ childCount ? groupLabel() : tr('改为归档', 'Archive instead') }}
      </button>
      <button class="btn ghost" @click="emit('close')">{{ tr('取消', 'Cancel') }}</button>
      <button class="btn danger solid" :disabled="!!childCount" @click="remove">{{ tr('删除', 'Delete') }}</button>
    </template>
  </Modal>
</template>
