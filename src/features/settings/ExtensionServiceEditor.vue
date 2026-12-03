<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import SettingsPage from '../../ui/components/SettingsPage.vue';

withDefaults(defineProps<{ open?: boolean; creating?: boolean; title: string }>(), { open: true });
const emit = defineEmits<{ close: []; remove: [] }>();
const mobile = useIsMobile();
</script>

<template>
  <SettingsPage
    compact
    :page="mobile"
    :open="open"
    :force-dialog="creating"
    :content-class="mobile ? 'settings-editor mobile-settings-page' : 'settings-editor'"
    :title="title"
    @close="emit('close')"
  >
    <slot />
    <template #footer>
      <button v-if="mobile" type="button" class="btn danger ghost" @click="emit('remove')">
        {{ tr('删除服务', 'Delete service') }}
      </button>
      <slot name="actions" />
      <button type="button" class="btn primary" @click="emit('close')">{{ tr('完成', 'Done') }}</button>
    </template>
  </SettingsPage>
</template>
