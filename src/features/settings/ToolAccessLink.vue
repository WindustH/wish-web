<script setup lang="ts">
import { inject, computed } from 'vue';
import { useRouter } from 'vue-router';
import { configDraftKey } from './useConfigDraft.ts';
import SettingsLink from '../../domain/settings/SettingsLink.vue';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{ target: 'extensions' | 'mcp' | 'skills'; status?: string }>();
const { draft } = inject(configDraftKey)!;
const router = useRouter();
const summary = computed(() => {
  const t = draft.value.defaults.tools;
  if (props.target === 'extensions') return props.status;
  if (!t?.shell) return tr('需要 Shell', 'Requires Shell');
  return t[props.target] ? tr('已启用', 'On') : tr('已停用', 'Off');
});
</script>
<template>
  <section class="set-section" v-if="draft.defaults.tools">
    <div class="set-card">
      <SettingsLink
        icon="tool"
        :title="tr('新会话工具权限', 'New session access')"
        :summary="summary"
        @click="router.push({ path: '/settings', query: { section: 'tools', focus: target } })"
      />
    </div>
  </section>
</template>
