<script setup lang="ts">
import { computed } from 'vue';
import { useTranscriptChat } from './transcriptChat.ts';
import { tr } from '../../core/i18n/tr.ts';
import { showError } from '../../ui/errorDialog.ts';
import RunRetryButton from '../../domain/chat/RunRetryButton.vue';
const props = defineProps<{ session: string; sequence?: number }>();
const { chat, readOnly } = useTranscriptChat();
const failure = computed(() => {
  const snapshot = chat.snapshot.value;
  if (readOnly || snapshot?.id !== props.session || snapshot.running || chat.stream.value.active) return null;
  // Suspended.outcome references an event ID, not its history sequence.
  const outcomeId = snapshot.status?.state?.Suspended?.outcome;
  if (outcomeId == null) return null;
  const outcome = chat.entries.value.find((entry) => entry.event_id === outcomeId);
  const failure = outcome?.payload.failure ?? snapshot.last_error;
  return props.sequence == null || outcome?.seq === props.sequence ? failure : null;
});
const continueConversation = computed(
  () => failure.value?.code === 'run.tool_outcome_unknown' || failure.value?.code === 'run.model_turn_limit',
);
async function retry() {
  if (!failure.value || chat.retryingRun.value) return;
  try {
    await chat.retryRun(props.session);
  } catch (error) {
    showError({ title: tr('重试失败', 'Retry failed'), error });
  }
}
</script>
<template>
  <RunRetryButton
    v-if="failure"
    :busy="chat.retryingRun.value"
    :continue-conversation="continueConversation"
    @retry="retry"
  />
</template>
