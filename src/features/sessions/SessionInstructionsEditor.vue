<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SessionView } from '../../core/api/projections.ts';
import { sessionGet, sessionUpdateInstructions } from '../../core/api/endpoints.ts';
import { getConnectionScope, isApiError } from '../../core/api/client.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { toast } from '../../ui/toast.ts';

const props = defineProps<{ session: SessionView; locked: boolean }>();
const title = computed(() => tr('附加系统提示词', 'Additional system instructions'));
const revision = ref(props.session.revision);
const source = ref(props.session.custom_instructions);
const draft = ref(source.value ?? '');
const dirty = computed(() => typeof source.value === 'string' && draft.value !== source.value);
const busy = ref(false);
const invalid = computed(() => new TextEncoder().encode(draft.value).length > 65536);
const error = ref('');
const conflict = ref<SessionView>();
watch(
  () => props.session,
  (snapshot) => {
    // While editing, preserve the revision on which the draft was based. A live
    // refresh must not silently turn a stale draft into an unconditional update.
    if (!dirty.value && !busy.value && !conflict.value) adopt(snapshot);
  },
);
function adopt(snapshot: SessionView, keepDraft = false) {
  source.value = snapshot.custom_instructions;
  revision.value = snapshot.revision;
  if (!keepDraft) draft.value = source.value ?? '';
}
function discard() {
  adopt(conflict.value ?? props.session);
  error.value = '';
  conflict.value = undefined;
}
function keepDraftOnNewRevision() {
  if (!conflict.value || typeof conflict.value.custom_instructions !== 'string') return;
  adopt(conflict.value, true);
  conflict.value = undefined;
  error.value = '';
}
async function save() {
  if (!dirty.value || busy.value || props.locked || conflict.value || invalid.value) return;
  const id = props.session.id;
  const scope = getConnectionScope();
  const current = () => chat.sessionId.value === id && getConnectionScope() === scope;
  busy.value = true;
  error.value = '';
  try {
    const next = await sessionUpdateInstructions(id, draft.value, revision.value);
    if (!current()) return;
    if (typeof next.custom_instructions !== 'string')
      throw Error(tr('服务器未确认提示词修改。', 'The server did not confirm the instructions change.'));
    adopt(next);
    chat.adoptSnapshot(id, next);
    toast(tr('提示词已保存。下次模型请求将使用新设置。', 'Instructions saved for the next model request.'));
  } catch (cause) {
    if (!current()) return;
    if (isApiError(cause, 'session.changed', 409)) {
      error.value = tr(
        '保存前会话已在别处更新。你的草稿仍在；请先核对最新版本。',
        'The session changed elsewhere. Your draft is intact; review the latest version first.',
      );
      try {
        const latest = await sessionGet(id);
        if (current()) {
          conflict.value = latest;
          chat.adoptSnapshot(id, latest);
        }
      } catch {
        /* Leave the draft and describe the conflict even if refresh fails. */
      }
    } else error.value = describeError(cause).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="set-section session-instructions-editor">
    <header class="set-section-head">
      <h3>{{ title }}</h3>
      <p>
        {{
          tr(
            '只影响后续的模型请求；留空可移除这一段，不影响其他系统指令。',
            'Only affects future model requests. Leave blank to remove this section without changing other system instructions.',
          )
        }}
      </p>
    </header>
    <p v-if="source === undefined" class="instruction-note">
      {{ tr('当前服务器不支持编辑会话附加提示词。', 'This server does not support editing session instructions.') }}
    </p>
    <p v-else-if="source === null" class="instruction-note">
      {{
        tr(
          '无法确认旧提示词的来源，为避免改错原始指令，这里不能编辑。',
          'The source of the legacy instructions is ambiguous, so they cannot be edited safely here.',
        )
      }}
    </p>
    <template v-else>
      <textarea v-model="draft" class="input session-instructions-field" :aria-label="title" :disabled="busy" />
      <p v-if="locked" class="instruction-note">
        {{ tr('运行结束后才能保存。', 'You can save once the current run ends.') }}
      </p>
      <p v-if="invalid" class="instruction-note" role="alert">
        {{ tr('提示词不能超过 64 KiB。', 'Instructions cannot exceed 64 KiB.') }}
      </p>
      <p v-if="error" class="instruction-note" role="alert">{{ error }}</p>
      <div v-if="conflict" class="set-card instruction-conflict">
        <span>{{ tr('当前已保存版本', 'Currently saved version') }}</span>
        <pre>{{
          conflict.custom_instructions || tr('没有可编辑的附加提示词', 'No editable additional instructions')
        }}</pre>
        <button
          v-if="typeof conflict.custom_instructions === 'string'"
          type="button"
          class="btn ghost"
          @click="keepDraftOnNewRevision"
        >
          {{ tr('继续使用我的草稿', 'Keep editing my draft') }}
        </button>
      </div>
      <div class="instruction-actions">
        <button type="button" class="btn ghost" :disabled="busy || (!dirty && !conflict)" @click="discard">
          {{ tr('放弃提示词修改', 'Discard instruction edits') }}
        </button>
        <button
          type="button"
          class="btn primary"
          :disabled="!dirty || busy || locked || invalid || !!conflict"
          @click="save"
        >
          {{ tr('保存提示词', 'Save instructions') }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.session-instructions-field {
  display: block;
  min-height: 104px;
  width: 100%;
  resize: vertical;
}
.instruction-note {
  color: var(--fg-muted);
  font-size: 13px;
  line-height: 1.5;
  margin: 8px 0;
}
.instruction-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-block: 8px;
}
.instruction-conflict {
  padding: 10px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.instruction-conflict pre {
  white-space: pre-wrap;
  max-height: 100px;
  overflow: auto;
}
</style>
