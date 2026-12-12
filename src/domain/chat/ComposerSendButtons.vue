<script setup lang="ts">
// During a run, an empty draft offers stop; a populated draft offers queue-send instead.
// On the start page, an empty draft with custom session settings offers creating the session directly.
import Hint from '../../ui/components/Hint.vue';
import Icon from '../../ui/components/Icon.vue';
import { useShortcutHint } from '../../ui/composables/useShortcutHint.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';

defineProps<{
  running: boolean;
  sending: boolean;
  canSend: boolean;
  canCreate?: boolean;
  queueable: boolean;
  showShortcut: boolean;
}>();
const shortcut = useShortcutHint('interruptReply');
const emit = defineEmits<{ send: []; stop: []; create: [] }>();
</script>

<template>
  <Hint v-if="queueable" :text="i18n.t('chat.queueSend')"
    ><button class="send-btn" :disabled="sending" :aria-label="i18n.t('chat.queueSend')" @click="emit('send')">
      <Icon v-if="sending" name="loader-circle" class="spin" /><Icon
        v-else
        name="arrow-up"
        class="send-arrow"
      /></button
  ></Hint>
  <Hint
    v-else
    :text="
      running
        ? `${i18n.t('chat.stop')}${showShortcut && shortcut.label.value ? ` (${shortcut.label.value})` : ''}`
        : canCreate
          ? tr('创建会话', 'Create session')
          : i18n.t('chat.send')
    "
    ><button
      :aria-keyshortcuts="running && showShortcut ? shortcut.aria.value : undefined"
      class="send-btn"
      :class="{ stop: running }"
      :disabled="sending || (!running && !canSend && !canCreate)"
      :aria-label="running ? i18n.t('chat.stop') : canCreate ? tr('创建会话', 'Create session') : i18n.t('chat.send')"
      @click="running ? emit('stop') : canCreate ? emit('create') : emit('send')"
    >
      <Icon v-if="sending" name="loader-circle" class="spin" />
      <Icon v-else-if="running" name="square" />
      <Icon v-else-if="canCreate" name="plus" />
      <Icon v-else name="arrow-up" class="send-arrow" /></button
  ></Hint>
</template>
