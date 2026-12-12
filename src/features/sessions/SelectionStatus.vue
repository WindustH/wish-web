<script setup lang="ts">
// A picker's own notes go in the default slot, between the failure and the progress.
import Spinner from '../../ui/components/Spinner.vue';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { i18n } from '../../core/i18n/index.ts';

defineProps<{
  error: unknown;
  conflict: boolean;
  loading: boolean;
  saving: boolean;
  busy: boolean;
  loadingText: string;
}>();
const emit = defineEmits<{ retry: [] }>();
</script>

<template>
  <div v-if="error" class="command-status load-error" role="alert">
    {{ conflict ? i18n.t('model.conflict') : describeError(error).message
    }}<button class="btn ghost sm" :disabled="loading || saving" @click="emit('retry')">
      {{ i18n.t('common.retry') }}
    </button>
  </div>
  <slot />
  <p v-if="busy" class="command-status hint" role="status">
    <Spinner /> {{ saving ? i18n.t('picker.switching') : loadingText }}
  </p>
</template>
