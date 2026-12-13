<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import type { DisplayFailure } from '../../core/api/failures.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { i18n } from '../../core/i18n/index.ts';
const props = defineProps<{ failure: DisplayFailure; heading?: string }>();
const limited = computed(() => props.failure.code === 'run.model_turn_limit');
</script>
<template>
  <div class="history-error" :class="{ limited }" :role="limited ? 'status' : 'alert'">
    <strong>{{
      heading ?? (limited ? tr('已达单次运行轮数上限', 'Turn limit reached') : i18n.t('chat.runFailed'))
    }}</strong>
    <p>{{ describeError(failure).message }}</p>
    <small v-if="failure.family">{{ failure.family }}</small>
    <slot />
  </div>
</template>
<style scoped>
.history-error {
  margin: 12px 0;
  padding: 12px 16px;
  border: 1px solid var(--err-border);
  border-radius: var(--radius);
  background: var(--err-bg);
  color: var(--err);
  overflow-wrap: anywhere;
  user-select: text;
}
.history-error.limited {
  --err: var(--fg-muted);
  --err-border: var(--line);
  border-color: var(--line);
  background: var(--bg-raised);
  color: var(--fg-muted);
}
.history-error strong {
  font-size: 13px;
}
.history-error p {
  margin: 6px 0;
  font-size: 13px;
  white-space: pre-wrap;
}
.history-error small {
  font-size: 11px;
}
</style>
