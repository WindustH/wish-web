<script setup lang="ts">
import { i18n } from '../../core/i18n/index.ts';
import FadeText from '../../ui/components/FadeText.vue';
import Hint from '../../ui/components/Hint.vue';

defineProps<{
  model: string;
  effort: string;
  modelOpen?: boolean;
  effortOpen?: boolean;
  disabled?: boolean;
  effortHint?: string;
}>();
const emit = defineEmits<{ model: []; effort: [] }>();
</script>

<template>
  <span class="model-selection">
    <Hint :text="i18n.t('model.chipTitle')">
      <button
        type="button"
        class="model-chip"
        aria-haspopup="dialog"
        :aria-label="`${i18n.t('model.title')}: ${model}`"
        :aria-expanded="modelOpen"
        :disabled="disabled"
        @click="emit('model')"
      >
        <FadeText :text="model" />
      </button>
    </Hint>
    <span class="selection-dot" aria-hidden="true">·</span>
    <Hint :text="effortHint || i18n.t('reasoning.title')">
      <button
        type="button"
        class="reasoning-chip"
        aria-haspopup="dialog"
        :aria-label="`${i18n.t('reasoning.title')}: ${effort}`"
        :aria-expanded="effortOpen"
        :disabled="disabled"
        @click="emit('effort')"
      >
        <FadeText :text="effort.toUpperCase()" />
      </button>
    </Hint>
  </span>
</template>
