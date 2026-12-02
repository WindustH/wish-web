<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef } from 'vue';
import { useRouter } from 'vue-router';
import {
  sessionDeletePreview,
  sessionDeleteSubtree,
  type SessionDeletePreview,
  type MemberBusy,
} from '../../core/api/endpoints.ts';
import { ApiError, getConnectionScope } from '../../core/api/client.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import Modal from '../../ui/components/Modal.vue';
import { toast } from '../../ui/toast.ts';
import { busyMessage } from './busyDeletion.ts';
import { finalizeRemovedSession } from './sessionActions.ts';
import { isMemberBusy, validDeletePreview, type TreeDeleteRequest } from './subtreeDeletion.ts';
const props = defineProps<{ request: TreeDeleteRequest }>();
const emit = defineEmits<{ close: [] }>();
const router = useRouter(),
  preview = shallowRef<SessionDeletePreview>(),
  busy = shallowRef<MemberBusy[]>([]),
  issue = ref(''),
  reading = ref(false),
  submitting = ref(false);
const controller = new AbortController();
onScopeDispose(() => controller.abort());
const ready = computed(
  () => !!preview.value && !reading.value && !submitting.value && !busy.value.length && !issue.value,
);
const scopeMatches = () => props.request.scope === getConnectionScope();
async function read() {
  if (reading.value || submitting.value || !scopeMatches()) return;
  reading.value = true;
  preview.value = undefined;
  busy.value = [];
  issue.value = '';
  try {
    const p = await sessionDeletePreview(props.request.id, controller.signal);
    if (controller.signal.aborted || !scopeMatches()) return;
    if (!validDeletePreview(p, props.request.id))
      throw Error(tr('无效的删除预览，请重新读取。', 'Invalid deletion preview. Review again.'));
    preview.value = p;
    busy.value = p.busy;
  } catch (e) {
    if (!controller.signal.aborted)
      issue.value =
        e instanceof ApiError && e.status === 404
          ? tr(
              '无法预览：会话已不存在，或服务器不支持此操作。',
              'Preview unavailable: the session is missing or the server does not support this operation.',
            )
          : describeError(e).message;
  } finally {
    reading.value = false;
  }
}
onMounted(read);
async function submit() {
  const p = preview.value;
  if (!ready.value || !p || !scopeMatches()) return;
  submitting.value = true;
  try {
    await sessionDeleteSubtree(p);
    if (!scopeMatches()) return;
    finalizeRemovedSession(p.root_id);
    if (router.currentRoute.value.params.id === p.root_id) void router.replace('/sessions');
    toast(tr(`已永久删除 ${p.included_sessions} 个会话。`, `Permanently deleted ${p.included_sessions} sessions.`));
    emit('close');
  } catch (e) {
    preview.value = undefined;
    const conflict = e instanceof ApiError && e.status === 409 && e.detail === busyMessage;
    if (conflict) {
      const entries = (e.details as { busy?: unknown } | null)?.busy;
      busy.value = Array.isArray(entries) ? entries.filter(isMemberBusy) : [];
    }
    issue.value = describeError(e).message;
  } finally {
    submitting.value = false;
  }
}
const memberNames = computed(() => {
  const members = new Map<string, { name: string; work: MemberBusy[] }>();
  for (const e of busy.value) {
    const m = members.get(e.session_id) ?? { name: e.session_name || e.session_id, work: [] };
    m.work.push(e);
    members.set(e.session_id, m);
  }
  return members;
});
const kinds = computed(() => ({
  run: tr('回合', 'Run'),
  task: tr('任务', 'Task'),
  terminal: tr('终端', 'Terminal'),
  browser: tr('浏览器', 'Browser'),
}));
</script>
<template>
  <Modal
    compact
    :open="true"
    content-class="tree-delete-dialog"
    :dismissable="!submitting"
    :title="tr('永久删除会话及其下级？', 'Permanently delete this session and its descendants?')"
    @close="!submitting && emit('close')"
  >
    <strong>{{ preview?.name || request.name }}</strong>
    <p v-if="reading" role="status">{{ tr('正在读取删除范围…', 'Checking deletion scope…') }}</p>
    <p v-if="preview">
      {{
        tr(
          `下级 ${preview.included_sessions - 1} 个，含所选会话共 ${preview.included_sessions} 个。所有记录将永久删除，不生成归档，无法恢复。`,
          `Descendants: ${preview.included_sessions - 1}. Total including this session: ${preview.included_sessions}. Records are permanently deleted without an archive. This cannot be undone.`,
        )
      }}
    </p>
    <p v-if="issue" role="alert" class="load-error">{{ issue }}</p>
    <template v-if="busy.length"
      ><p>
        {{
          tr(
            '以下会话仍有活动，整组未删除。请手动停止工作后重新预览。',
            'Work is still active. Nothing was deleted. Stop it manually, then review again.',
          )
        }}
      </p>
      <ul class="member-list">
        <li v-for="[id, m] in memberNames" :key="id">
          <strong>{{ m.name }}</strong>
          <div v-for="(e, i) in m.work" :key="i">{{ kinds[e.kind] }} · {{ e.label }}</div>
        </li>
      </ul></template
    >
    <template #footer
      ><button class="btn ghost" :disabled="submitting" @click="emit('close')">{{ tr('取消', 'Cancel') }}</button
      ><button v-if="issue || busy.length" class="btn" :disabled="reading" @click="read">
        {{ tr('重新预览', 'Review again') }}</button
      ><button v-else class="btn danger solid" :disabled="!ready" @click="submit">
        {{ submitting ? tr('正在删除…', 'Deleting…') : tr('永久删除', 'Delete permanently') }}
      </button></template
    >
  </Modal>
</template>
<style scoped>
strong,
p,
li {
  overflow-wrap: anywhere;
}
.member-list {
  max-height: 35dvh;
  overflow: auto;
  overscroll-behavior: contain;
  padding-inline-start: 20px;
}
</style>
