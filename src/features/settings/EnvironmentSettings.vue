<script setup lang="ts">
import { inject } from 'vue';
import { configDraftKey } from './useConfigDraft.ts';
import SettingsGroup from '../../domain/settings/SettingsGroup.vue';
import ServerShellSettings from '../../domain/settings/ServerShellSettings.vue';
import { tr } from '../../core/i18n/tr.ts';
const { draft, busy, shells } = inject(configDraftKey)!;
</script>
<template>
  <fieldset class="settings-form" :disabled="busy">
    <SettingsGroup
      v-if="draft.shell"
      data-setting="program"
      :title="tr('智能体 Shell', 'Agent shell')"
      :note="
        tr(
          '保存后从下一条命令开始生效。已单独配置 Shell 的会话和交互终端不受影响。',
          'Applies to the next command. Session overrides and interactive terminals are unaffected.',
        )
      "
    >
      <ServerShellSettings :value="draft.shell" :catalog="shells" />
    </SettingsGroup>
    <SettingsGroup data-setting="browser" :title="tr('服务器浏览器', 'Server browser')">
      <label class="set-row"
        ><span class="set-label"
          ><span>{{ tr('可执行文件路径', 'Executable path') }}</span></span
        >
        <input
          v-model="draft.browser_executable"
          class="input"
          :placeholder="tr('自动检测 Chromium', 'Detect Chromium automatically')"
        />
      </label>
    </SettingsGroup>
  </fieldset>
</template>
