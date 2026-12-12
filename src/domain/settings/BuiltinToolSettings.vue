<script setup lang="ts">
import { ref } from 'vue';
import type { ToolSwitches } from '../../core/sessionExecutionTypes.ts';
import ScriptPermissionsDialog from './ScriptPermissionsDialog.vue';
import SwitchRow from './SwitchRow.vue';
import { tr } from '../../core/i18n/tr.ts';
import ToolSwitchRows from './ToolSwitchRows.vue';
import ToolSettingsDialog from './ToolSettingsDialog.vue';
import ToolSettingsEntry from './ToolSettingsEntry.vue';

defineProps<{ disabled?: boolean }>();
const tools = defineModel<ToolSwitches>({ required: true });
const open = ref(false);
const permissionsOpen = ref(false);
</script>

<template>
  <SwitchRow icon="terminal" v-model="tools.shell" name="Shell" :disabled="disabled" />
  <template v-if="tools.script_permissions">
    <ToolSettingsEntry
      :title="tr('脚本权限', 'Script permissions')"
      icon="script-permissions"
      :disabled="disabled"
      @click="permissionsOpen = true"
    />
    <ScriptPermissionsDialog
      v-model="tools.script_permissions"
      :open="permissionsOpen"
      :shell="tools.shell"
      :disabled="disabled"
      @close="permissionsOpen = false"
    />
  </template>
  <ToolSettingsEntry :title="tr('内置工具', 'Built-in tools')" icon="tool" :disabled="disabled" @click="open = true" />
  <ToolSettingsDialog :open="open" :title="tr('内置工具', 'Built-in tools')" :disabled="disabled" @close="open = false">
    <ToolSwitchRows v-model="tools" :disabled="disabled" short-labels />
  </ToolSettingsDialog>
</template>
