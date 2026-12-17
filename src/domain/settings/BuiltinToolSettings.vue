<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ToolSwitches } from '../../core/sessionExecutionTypes.ts';
import ScriptPermissionsDialog from './ScriptPermissionsDialog.vue';
import SwitchRow from './SwitchRow.vue';
import { tr } from '../../core/i18n/tr.ts';
import ToolSwitchRows from './ToolSwitchRows.vue';
import ToolSettingsDialog from './ToolSettingsDialog.vue';
import SettingsLink from './SettingsLink.vue';
import SettingsGroup from './SettingsGroup.vue';
import ToolExecutionRow from './ToolExecutionRow.vue';
import ToolBackgroundRow from './ToolBackgroundRow.vue';

type ExtensionRow = { key: 'web_search' | 'web_fetch' | 'image_generate'; name: string; hint: string; icon?: string };
const props = defineProps<{
  extensionRows: readonly ExtensionRow[];
  disabled?: boolean;
  running?: boolean;
  searchAvailable?: boolean | null;
}>();
const tools = defineModel<ToolSwitches>({ required: true });
const execution = defineModel<'Serial' | 'Parallel'>('execution', { required: true });
const background = defineModel<boolean>('background', { required: true });
const page = ref<'builtin' | 'extensions' | 'script'>();
const locked = computed(() => props.disabled || props.running);
const builtinCount = computed(() => {
  const t = tools.value;
  return [t.browser, t.blob !== false, t.history_search !== false, t.sessions, t.ask_user, t.elicit, t.shell].filter(
    Boolean,
  ).length;
});
const extensionCount = computed(() => props.extensionRows.filter((row) => tools.value[row.key]).length);
function count(n: number, total: number) {
  return tr(`${n}/${total} 启用`, `${n}/${total} on`);
}
// These switches control the active engine only. Replace the nested object so
// a new-session override never mutates its inherited defaults.
function serviceGrant(key: 'mcp' | 'skills') {
  return computed({
    get: () => (tools.value.shell ? tools.value[key] : !!tools.value.script_permissions?.[key]),
    set: (enabled: boolean) => {
      if (locked.value) return;
      if (tools.value.shell) tools.value[key] = enabled;
      else if (tools.value.script_permissions?.[key] !== undefined)
        tools.value.script_permissions = { ...tools.value.script_permissions, [key]: enabled };
    },
  });
}
const mcp = serviceGrant('mcp');
const skills = serviceGrant('skills');
const engineNote = computed(() => {
  if (tools.value.shell)
    return tr('Shell 使用宿主机权限，不受脚本权限限制。', 'Shell uses host permissions, not script permissions.');
  if (tools.value.script_permissions?.mcp !== undefined)
    return tr(
      '使用 JavaScript。MCP 和 Skill 与 Shell 分别授权。Task 需要 Shell。',
      'JavaScript uses separate MCP and Skill permissions. Task requires Shell.',
    );
  return tr('当前服务器的 MCP、Skill 和 Task 需要 Shell。', 'This server requires Shell for MCP, Skills and Task.');
});
</script>
<template>
  <SettingsGroup
    data-setting="execution"
    :title="tr('执行方式', 'Execution')"
    :note="
      running ? tr('本轮运行结束后可修改工具设置。', 'Tool settings can be changed when this run ends.') : undefined
    "
  >
    <ToolExecutionRow v-model="execution" :disabled="locked" />
    <ToolBackgroundRow v-model="background" :disabled="locked" data-setting="background" />
  </SettingsGroup>
  <SettingsGroup :title="tr('执行引擎', 'Execution engine')" :note="engineNote">
    <SwitchRow data-setting="shell" icon="terminal" v-model="tools.shell" name="Shell" :disabled="locked" />
    <SettingsLink
      class="tool-settings-entry"
      v-if="tools.script_permissions"
      data-setting="script"
      :title="tr('脚本权限', 'Script permissions')"
      icon="script-permissions"
      :summary="
        tr(
          `白名单 ${tools.script_permissions.directories.length}`,
          `${tools.script_permissions.directories.length} grants`,
        )
      "
      :disabled="locked"
      @click="page = 'script'"
    />
  </SettingsGroup>
  <SettingsGroup :title="tr('工具能力', 'Capabilities')">
    <SettingsLink
      class="tool-settings-entry"
      data-setting="builtin"
      :title="tr('内置工具', 'Built-in tools')"
      icon="tool"
      :summary="count(builtinCount, tools.elicit === undefined ? 6 : 7)"
      :disabled="locked"
      @click="page = 'builtin'"
    />
    <SettingsLink
      class="tool-settings-entry"
      v-if="extensionRows.length"
      data-setting="extensions"
      :title="tr('扩展工具', 'Extension tools')"
      icon="extensions"
      :summary="count(extensionCount, extensionRows.length)"
      :disabled="locked"
      @click="page = 'extensions'"
    />
    <SwitchRow
      v-if="tools.context !== undefined"
      data-setting="context"
      icon="context"
      v-model="tools.context"
      hint-icon
      :name="tr('上下文编程', 'Context scripting')"
      :hint="
        tr(
          '允许模型用隔离的 JavaScript 保存会话变量、整理上下文，不改写历史。上游计数和压缩可能产生费用。',
          'Let isolated JavaScript save session state and edit active context without rewriting history. Provider counts and compaction may incur charges.',
        )
      "
      :disabled="locked"
    />
    <SwitchRow
      data-setting="mcp"
      icon="mcp"
      v-model="mcp"
      :hint="
        !tools.shell && tools.script_permissions?.mcp !== undefined
          ? tr(
              '可调用已启用的 MCP 服务。服务自身不受脚本文件权限限制。',
              'Enabled MCP servers run with their own permissions, outside script file grants.',
            )
          : undefined
      "
      name="MCP"
      :disabled="locked || (!tools.shell && tools.script_permissions?.mcp === undefined)"
    />
    <SwitchRow
      data-setting="skills"
      icon="skill"
      v-model="skills"
      name="Skill"
      :disabled="locked || (!tools.shell && tools.script_permissions?.skills === undefined)"
    />
  </SettingsGroup>
  <ScriptPermissionsDialog
    v-if="tools.script_permissions"
    v-model="tools.script_permissions"
    :open="page === 'script'"
    :shell="tools.shell"
    :disabled="locked"
    @close="page = undefined"
  />
  <ToolSettingsDialog
    :open="page === 'builtin'"
    :title="tr('内置工具', 'Built-in tools')"
    :disabled="locked"
    @close="page = undefined"
  >
    <ToolSwitchRows v-model="tools" :disabled="locked" short-labels />
  </ToolSettingsDialog>
  <ToolSettingsDialog
    :open="page === 'extensions'"
    :title="tr('扩展工具', 'Extension tools')"
    :disabled="locked"
    @close="page = undefined"
  >
    <ToolSwitchRows
      v-model="tools"
      :extension-rows="extensionRows"
      :search-available="searchAvailable"
      :disabled="locked"
      short-labels
    />
  </ToolSettingsDialog>
</template>
