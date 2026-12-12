<script setup lang="ts">
import { computed, inject, ref, watch, onScopeDispose, onDeactivated } from 'vue';
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { prefs, type TerminalEngine } from '../../core/state/prefsSlice.ts';
import { configDraftKey } from './useConfigDraft.ts';
import SettingHint from '../../domain/settings/SettingHint.vue';
import SelectField from '../../ui/components/SelectField.vue';
import ColorField from '../../ui/components/ColorField.vue';
import { parseTerminalTheme, terminalThemeSizeLimit } from '../../ui/terminalThemeImport.ts';
import { terminalColorNames, wishTerminalTheme } from '../../ui/terminalTheme.ts';
import { tr } from '../../core/i18n/tr.ts';
const { draft, busy, shells } = inject(configDraftKey)!;
import type { TerminalSettings } from '../../core/configTypes.ts';
const defaults: TerminalSettings = {
  shell: '',
  persistence: 'none',
  per_session: false,
  session_name: '',
  font_size: 13,
  colors: {},
};
const settings = computed(() => draft.value.terminal ?? defaults);
function update<K extends keyof TerminalSettings>(key: K, value: TerminalSettings[K]) {
  draft.value.terminal = { ...settings.value, [key]: value };
}
const customShell = 'custom:';
const editingShell = ref(false);
watch(draft, () => {
  editingShell.value = false;
});
const shellOptions = computed(() => [
  { value: '', label: tr('本机默认 Shell', 'Host default shell'), annotation: shells.value?.default.program },
  ...(shells.value?.installed ?? []).map(({ program }) => ({ value: program, label: program })),
  { value: customShell, label: tr('自定义路径…', 'Custom path…') },
]);
const shellSelection = computed({
  get: () =>
    editingShell.value || !shellOptions.value.some(({ value }) => value === settings.value.shell)
      ? customShell
      : settings.value.shell,
  set: (value: string) => {
    editingShell.value = value === customShell;
    if (!editingShell.value) update('shell', value);
  },
});
function color(name: string, value?: string) {
  const colors = { ...settings.value.colors };
  if (value) colors[name] = value;
  else delete colors[name];
  update('colors', colors);
}
const hasCustomColors = computed(() => Object.keys(settings.value.colors).length > 0);
const theme = computed(() => wishTerminalTheme(settings.value.colors));
const labels: Record<string, string> = {
  background: tr('背景', 'Background'),
  foreground: tr('文字', 'Text'),
  cursor: tr('光标', 'Cursor'),
  selectionBackground: tr('选区', 'Selection'),
};
const persistenceHelp = computed(() =>
  [
    settings.value.persistence === 'none'
      ? tr(
          '切换页面时终端保持运行。退出 Wish 时终端关闭。按 Ctrl-D 退出 Shell 后会自动启动新的 Shell。',
          'The terminal stays open across pages and closes when you leave Wish. Pressing Ctrl-D starts a new shell.',
        )
      : tr(
          '服务器需要安装所选工具。离开时任务继续运行，再次打开可连接到原会话。',
          'Install the selected tool on the server. Jobs keep running when you leave. Reopen the terminal to reconnect.',
        ),
    tr(
      'Shell 和持久化设置在下次连接时生效。已有的持久化会话沿用原 Shell。',
      'Shell and persistence changes apply on the next connection. Existing persistent sessions keep their shell.',
    ),
  ].join('\n\n'),
);
const themeFile = ref<HTMLInputElement>();
const importMessage = ref(''),
  importFailed = ref(false);
let disposed = false,
  importVersion = 0;
onScopeDispose(() => {
  disposed = true;
});
onDeactivated(() => {
  importVersion++;
  importMessage.value = '';
  importFailed.value = false;
});
async function importTheme(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  const version = ++importVersion;
  importMessage.value = '';
  importFailed.value = false;
  try {
    if (file.size > terminalThemeSizeLimit) throw new Error('theme_size');
    const colors = parseTerminalTheme(await file.text());
    if (disposed || version !== importVersion) return;
    update('colors', colors);
    importMessage.value = tr(
      `已导入 ${file.name} · ${Object.keys(colors).length} 色，保存后生效`,
      `Imported ${file.name} · ${Object.keys(colors).length} colors. Save to apply.`,
    );
  } catch (cause) {
    if (disposed || version !== importVersion) return;
    importFailed.value = true;
    const code = cause instanceof Error ? cause.message : '';
    importMessage.value =
      code === 'theme_size'
        ? tr('主题文件不能超过 256 KiB。', 'Theme files must be no larger than 256 KiB.')
        : code === 'theme_empty'
          ? tr(
              '文件中没有可用的终端颜色。支持 Wish/xterm JSON 和 .itermcolors。',
              'No terminal colors found. Use Wish/xterm JSON or .itermcolors.',
            )
          : code === 'theme_color'
            ? tr('主题中有无效颜色，原配色未改动。', 'The theme contains an invalid color. Existing colors were kept.')
            : tr(
                '无法读取主题格式，请选择 JSON 或 .itermcolors 文件。',
                'Could not read this theme. Choose a JSON or .itermcolors file.',
              );
  }
}
function resetColors() {
  importVersion++;
  update('colors', {});
  importMessage.value = '';
  importFailed.value = false;
}
function fontInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const value = Number(input.value);
  if (input.value !== '' && Number.isInteger(value) && value >= 8 && value <= 32) update('font_size', value);
}
function fontCommit(event: Event) {
  const input = event.target as HTMLInputElement;
  const value = Number(input.value);
  update('font_size', input.value === '' ? 13 : Math.max(8, Math.min(32, Math.round(value) || 13)));
  input.value = String(settings.value.font_size);
}
</script>
<template>
  <fieldset class="settings-form" :disabled="busy">
    <section class="set-section" data-setting="engine">
      <header class="set-section-head">
        <h3>
          {{ tr('本机渲染', 'Rendering') }}<small class="settings-scope">{{ tr('仅此设备', 'This device') }}</small>
        </h3>
      </header>
      <div class="set-card">
        <div class="set-row">
          <span class="set-label">{{ tr('终端引擎', 'Terminal engine') }}</span>
          <SelectField
            :model-value="prefs.terminalEngine.value"
            @update:model-value="prefs.setTerminalEngine($event as TerminalEngine)"
            :options="[
              { value: 'restty', label: 'restty · WebGPU / WebGL2' },
              { value: 'xterm', label: 'xterm.js' },
              { value: 'wraith', label: 'Wraith · WebGPU' },
            ]"
          />
        </div>
      </div>
    </section>
    <section class="set-section" data-setting="connection">
      <header class="set-section-head">
        <h3>
          {{ tr('连接与会话', 'Connection & sessions')
          }}<small class="settings-scope">{{ tr('服务器全局', 'Server-wide') }}</small>
        </h3>
        <p>
          {{ tr('仅用于交互终端，不改变智能体的 Shell。', 'Applies to interactive terminals, not the agent shell.') }}
        </p>
      </header>
      <div class="set-card">
        <div class="set-row">
          <span class="set-label"
            >Shell<small>{{ tr('启动时加载 profile。', 'Loads its profile on startup.') }}</small></span
          >
          <SelectField
            mobile-page
            aria-label="Shell"
            picker-title="Shell"
            v-model="shellSelection"
            :options="shellOptions"
            :disabled="busy"
          />
        </div>
        <label v-if="shellSelection === customShell" class="set-row">
          <span class="set-label">{{ tr('程序路径', 'Program path') }}</span>
          <input
            name="terminal-shell"
            :value="settings.shell"
            @input="update('shell', ($event.target as HTMLInputElement).value)"
            @change="update('shell', ($event.target as HTMLInputElement).value.trim())"
            class="input"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            :placeholder="tr('本机默认 Shell', 'Host default shell')"
          />
        </label>
        <div class="set-row">
          <div class="set-label">
            <div class="set-field-heading">
              <span>{{ tr('持久化', 'Persistence') }}</span>
              <SettingHint icon-only :label="tr('持久化说明', 'About terminal persistence')" :text="persistenceHelp" />
            </div>
          </div>
          <SelectField
            :model-value="settings.persistence"
            @update:model-value="update('persistence', $event as TerminalSettings['persistence'])"
            :options="[
              { value: 'none', label: tr('不启用', 'Off') },
              { value: 'tmux', label: 'tmux' },
              { value: 'zellij', label: 'zellij' },
            ]"
          />
        </div>
      </div>
      <div v-if="settings.persistence !== 'none'" class="set-card">
        <div class="set-row">
          <label class="set-label" for="terminal-per-session"
            >{{ tr('每个 Wish 会话使用独立会话', 'Separate session for each Wish session')
            }}<small>{{
              tr(
                '开启后自动创建并恢复；关闭时仅连接已有会话。',
                'When on, creates and restores a dedicated session. When off, attaches to existing sessions only.',
              )
            }}</small></label
          ><SwitchRoot
            id="terminal-per-session"
            class="cfg-switch"
            :model-value="settings.per_session"
            @update:model-value="update('per_session', $event)"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
        <label v-if="!settings.per_session" class="set-row"
          ><span class="set-label"
            >{{ tr('已有会话名', 'Existing session name')
            }}<small>{{
              tr('留空由复用器选择已有会话。', 'Leave empty to let the multiplexer select an existing session.')
            }}</small></span
          ><input
            :value="settings.session_name"
            @input="update('session_name', ($event.target as HTMLInputElement).value)"
            @change="update('session_name', ($event.target as HTMLInputElement).value.trim())"
            class="input"
            :placeholder="tr('自动选择', 'Automatic')"
            maxlength="128"
        /></label>
      </div>
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3 data-setting="colors">
          {{ tr('外观', 'Appearance') }}<small class="settings-scope">{{ tr('服务器全局', 'Server-wide') }}</small>
        </h3>
      </header>
      <div class="set-card">
        <label class="set-row inline"
          ><span class="set-label">{{ tr('字号（px）', 'Font size (px)') }}</span
          ><input
            :value="settings.font_size"
            @input="fontInput"
            @change="fontCommit"
            class="input terminal-size"
            type="number"
            min="8"
            max="32"
            step="1"
        /></label>
      </div>
      <div class="theme-heading">
        <h4>{{ tr('终端配色', 'Terminal colors') }}</h4>
        <div class="theme-actions">
          <input
            ref="themeFile"
            class="theme-file"
            type="file"
            accept=".json,.itermcolors,application/json"
            :aria-label="tr('导入终端主题', 'Import terminal theme')"
            @change="importTheme"
          />
          <button type="button" class="btn ghost sm" @click="themeFile?.click()">
            {{ tr('导入主题', 'Import theme') }}
          </button>
          <button type="button" class="btn ghost sm" :disabled="!hasCustomColors" @click="resetColors">
            {{ tr('恢复默认', 'Reset') }}
          </button>
        </div>
      </div>
      <p
        v-if="importMessage"
        class="theme-import-message"
        :class="{ error: importFailed }"
        :role="importFailed ? 'alert' : 'status'"
      >
        {{ importMessage }}
      </p>
      <div
        class="terminal-preview"
        :style="{ background: theme.background, color: theme.foreground, fontSize: settings.font_size + 'px' }"
      >
        <div>
          <span :style="{ color: theme.green }">wish</span> <span :style="{ color: theme.blue }">~/workspace</span> $
          echo Hello
        </div>
        <div>Hello<span class="preview-cursor" :style="{ background: theme.cursor }" /></div>
        <div class="ansi-preview">
          <span v-for="name in terminalColorNames.slice(4)" :key="name" :style="{ background: theme[name] }" />
        </div>
      </div>
      <div class="terminal-colors">
        <div v-for="name in terminalColorNames" :key="name" class="terminal-color">
          <span>{{ labels[name] || name }}</span>
          <ColorField
            :model-value="theme[name] || '#000000'"
            :label="labels[name] || name"
            @update:model-value="color(name, $event)"
          />
          <button
            type="button"
            class="btn ghost sm color-reset"
            :disabled="!settings.colors[name]"
            :aria-label="tr('恢复默认', 'Reset') + ': ' + (labels[name] || name)"
            @click="color(name)"
          >
            ↺
          </button>
        </div>
      </div>
    </section>
  </fieldset>
</template>
<style scoped>
.set-label {
  flex: 1;
  min-width: 0;
}
.set-label small {
  display: block;
  color: var(--fg-muted);
  font-weight: normal;
  margin-top: 4px;
}
.set-row > .input {
  max-width: 220px;
}
.set-row > .terminal-size {
  justify-self: end;
  margin-inline-start: auto;
  width: 90px;
}
.theme-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin: 16px 0 8px;
}
.theme-heading h4 {
  margin: 0;
  font: inherit;
  font-weight: 600;
}
.terminal-preview {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: 10px;
  font-family: var(--mono);
  line-height: 1.7;
  overflow: auto;
}
.preview-cursor {
  display: inline-block;
  width: 8px;
  height: 1em;
  margin-left: 2px;
  vertical-align: middle;
}
.ansi-preview {
  display: flex;
  gap: 3px;
  margin-top: 12px;
}
.ansi-preview span {
  height: 10px;
  flex: 1;
  border-radius: 2px;
}
.terminal-colors {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px 16px;
  margin-top: 16px;
}
.terminal-color {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  min-width: 0;
}
.terminal-color > span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.color-reset {
  min-height: 28px;
  width: 24px;
  padding: 2px;
}
.color-reset:disabled {
  opacity: 0;
}
.theme-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}
.theme-file {
  display: none;
}
.theme-import-message {
  font-size: 12px;
  color: var(--fg-muted);
  margin: 6px 0;
}
.theme-import-message.error {
  color: var(--err);
}
</style>
