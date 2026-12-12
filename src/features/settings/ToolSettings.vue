<script setup lang="ts">
import { extensionSwitchRows } from '../../extensions/settings.ts';
import type { SettingsConfig } from '../../core/configTypes.ts';
import BuiltinToolSettings from '../../domain/settings/BuiltinToolSettings.vue';
defineProps<{ config: SettingsConfig; busy: boolean; searchAvailable: boolean | null }>();
</script>
<template>
  <BuiltinToolSettings
    :data-dir="config.data_dir"
    :extension-rows="extensionSwitchRows"
    v-if="config.defaults.tools"
    v-model="config.defaults.tools"
    :disabled="busy"
    :search-available="searchAvailable"
    :execution="config.defaults.run?.tools ?? 'Parallel'"
    @update:execution="config.defaults.run = { ...config.defaults.run, tools: $event }"
    :background="config.defaults.run?.background_tools_on_input ?? true"
    @update:background="config.defaults.run = { ...config.defaults.run, background_tools_on_input: $event }"
  />
</template>
