<script setup lang="ts">
import { extensionModeLabel } from '../../extensions/settings.ts';

import { computed, inject } from 'vue';
import type { SearchProviderStatus } from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import ExtensionCategoryPicker from '../../domain/settings/ExtensionCategoryPicker.vue';
import ToolAccessLink from './ToolAccessLink.vue';
import { configDraftKey } from './useConfigDraft.ts';
import { extensionSections } from './settingsSections.ts';
import ImageGenerationSettings from './ImageGenerationSettings.vue';
import FetchSettings from './FetchSettings.vue';
import SearchSettings from './SearchSettings.vue';

const props = defineProps<{
  initialSection?: string;
  save: () => Promise<boolean>;
  statuses: Record<string, SearchProviderStatus>;
  statusesKnown: boolean;
}>();
const emit = defineEmits<{ checked: []; selected: [section: string] }>();
const { draft, busy, serverDirty, providerOptions, searchCatalog } = inject(configDraftKey)!;
const categories = computed(() =>
  extensionSections.value.map((item) => {
    const mode = extensionModeLabel(draft.value.defaults.tools, item.toolKey);
    const services = Object.values(draft.value[item.id]?.providers ?? {});
    const enabled = services.filter((service) => service.enabled).length;
    return {
      ...item,
      status:
        mode +
        ' · ' +
        tr(`${enabled}/${services.length} 个服务已启用`, `${enabled}/${services.length} services enabled`),
    };
  }),
);
const current = computed(() => extensionSections.value.find((item) => item.id === props.initialSection));
</script>

<template>
  <div class="extension-tools-settings">
    <ExtensionCategoryPicker v-if="!current" :categories="categories" @selected="emit('selected', $event)" />
    <template v-else>
      <ToolAccessLink
        :tools="draft.defaults.tools"
        target="extensions"
        :status="extensionModeLabel(draft.defaults.tools, current.toolKey)"
      />
      <ImageGenerationSettings v-if="current.id === 'image_generation'" />
      <FetchSettings v-else-if="current.id === 'fetch'" :save="save" />
      <SearchSettings
        v-else
        :config="draft"
        :models="providerOptions"
        :presets="searchCatalog"
        :save="save"
        :busy="busy"
        :dirty="serverDirty"
        :statuses="statuses"
        :statuses-known="statusesKnown"
        @checked="$emit('checked')"
      />
    </template>
  </div>
</template>

<style scoped>
.extension-tools-settings {
  min-width: 0;
}
</style>
