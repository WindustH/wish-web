<script setup lang="ts">
import { extensionSwitchRows } from '../../extensions/settings.ts';

// Settings that belong to this session alone: context compaction, its optional tools and its shell.
// New sessions keep taking the defaults from Settings.
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import * as api from '../../core/api/endpoints.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { tr } from '../../core/i18n/tr.ts';
import SessionPanelModal from '../../domain/chat/SessionPanelModal.vue';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { showError } from '../../ui/errorDialog.ts';
import { toast } from '../../ui/toast.ts';
import CompactionRows from '../../domain/settings/CompactionRows.vue';
import type { ShellSettings, ToolSwitches } from '../../core/sessionExecutionTypes.ts';
import ServerShellSettings from '../../domain/settings/ServerShellSettings.vue';
import type { ShellCatalog } from '../../core/api/endpoints.ts';
import '../../domain/settings/settings.css';
import BuiltinToolSettings from '../../domain/settings/BuiltinToolSettings.vue';
import ToolSwitchRows from '../../domain/settings/ToolSwitchRows.vue';
import ToolSettingsDialog from '../../domain/settings/ToolSettingsDialog.vue';
import ToolSettingsEntry from '../../domain/settings/ToolSettingsEntry.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import ToolBackgroundRow from '../../domain/settings/ToolBackgroundRow.vue';
import ToolExecutionRow from '../../domain/settings/ToolExecutionRow.vue';
import ModelEffortChip from '../../domain/providers/ModelEffortChip.vue';
import ModelSettings from './ModelSettings.vue';
import ReasoningSettings from './ReasoningSettings.vue';
import SessionInstructionsEditor from './SessionInstructionsEditor.vue';

const props = withDefaults(
  defineProps<{
    sidebar?: boolean;
    open?: boolean;
    embedded?: boolean;
    selectionModel?: string;
    selectionEffort?: string;
    selectionBusy?: boolean;
  }>(),
  { open: true },
);
defineEmits<{ close: [] }>();
const picker = ref<'' | 'model' | 'effort'>('');
watch([() => props.open, () => chat.sessionId.value], () => {
  picker.value = '';
});
const isMobile = useIsMobile();
const extensionsOpen = ref(false);
const snapshot = computed(() => chat.snapshot.value);
const running = computed(() => !!snapshot.value && ['running', 'compacting', 'queued'].includes(snapshot.value.phase));

type Compaction = { trigger_tokens: number; target_tokens: number; segment_tokens: number; [key: string]: unknown };
type Shell = ShellSettings;
const copyShell = (value?: Shell | null): Shell => ({
  program: value?.program ?? '',
  args: value?.args ? [...value.args] : null,
  env: value?.env ? { ...value.env } : undefined,
  use_network_proxy: value?.use_network_proxy ?? false,
});
const compaction = ref<Compaction | null>(null);
const tools = ref<ToolSwitches>({
  image_generate: false,
  video_generate: false,
  audio_generate: false,
  audio_transcribe: false,
  history_search: false,
  shell: false,
  ask_user: false,
  mcp: false,
  web_search: false,
  web_fetch: false,
  skills: false,
  sessions: false,
});
const execution = ref<'Serial' | 'Parallel'>('Parallel');
const backgroundTools = ref(false);
const ownShell = ref(false);
const cwd = ref('');
const shell = ref<Shell>({ program: '', args: null });
const source = ref('');
const draftValue = () =>
  JSON.stringify({
    cwd: cwd.value,
    compaction: compaction.value,
    execution: execution.value,
    backgroundTools: backgroundTools.value,
    tools: tools.value,
    shell: ownShell.value ? shell.value : null,
  });
const dirty = computed(() => !!source.value && draftValue() !== source.value);

let loadedFor: string | null = null;
function reset() {
  const current = snapshot.value;
  if (!current) return;
  loadedFor = current.id;
  execution.value = current.config?.run?.tools ?? 'Parallel';
  backgroundTools.value = current.config?.run?.background_tools_on_input ?? false;
  compaction.value = current.config?.compaction ? structuredClone(current.config.compaction) : null;
  const switches = current.descriptor?.tools;
  tools.value = {
    ...switches,
    shell: !!switches?.shell,
    ask_user: !!switches?.ask_user,
    mcp: !!switches?.mcp,
    web_search: !!switches?.web_search,
    web_fetch: !!switches?.web_fetch,
    skills: !!switches?.skills,
    sessions: !!switches?.sessions,
  };
  cwd.value = current.descriptor?.cwd ?? '';
  const own = current.descriptor?.shell_command;
  ownShell.value = !!own;
  shell.value = copyShell(own);
  source.value = draftValue();
}
// The page can open before the session's snapshot arrives (a direct link);
// build the draft once it does, and again for another session — never over edits.
watch(
  snapshot,
  (value) => {
    if (value && value.id !== loadedFor) reset();
  },
  { immediate: true },
);

// What the global settings would give: the reset target and the shell label.
const defaults = ref<Compaction | null>(null);
const catalog = ref<ShellCatalog | null>(null);
const globalShell = ref<Shell | null>(null);
const savedLater = () => tr('运行结束后才能保存这项修改', 'Can be saved once the current run ends');
// MCP and skills work through the shell for now; their switches say so while it is off.
const switchHint = (what: string) =>
  running.value ? savedLater() : tools.value.shell ? what : tr('目前需要先开启 Shell', 'Needs the shell on for now');
// Whether any search provider could answer a search now; unknown until read.
const searchAvailable = ref<boolean | null>(null);
let alive = true;
onUnmounted(() => {
  alive = false;
});
onMounted(async () => {
  const [base, shells, config, search] = await Promise.allSettled([
    api.configEffective(),
    api.shellCatalog(),
    api.configSnapshot(),
    api.searchProviders(),
  ]);
  if (!alive) return;
  if (base.status === 'fulfilled') defaults.value = base.value.session_config?.compaction ?? null;
  if (search.status === 'fulfilled') searchAvailable.value = search.value.available;
  if (shells.status === 'fulfilled') catalog.value = shells.value;
  if (config.status === 'fulfilled') globalShell.value = config.value.config.shell ?? null;
});
const shellName = (value: Shell | null) => {
  const program = value?.program || catalog.value?.default.program;
  return program ? program.split(/[\\/]/).pop() : tr('系统默认', 'System default');
};
const differsFromDefaults = computed(
  () => !!defaults.value && JSON.stringify(compaction.value) !== JSON.stringify(defaults.value),
);

// Leaving the global shell starts from its values rather than a blank choice.
// Following the global shell is the program list's first choice.
const followGlobal = computed({ get: () => !ownShell.value, set: (follow: boolean) => setOwnShell(!follow) });
function setOwnShell(own: boolean) {
  ownShell.value = own;
  // In place: the shell fields may write the program chosen right after.
  if (own && !snapshot.value?.descriptor?.shell_command && globalShell.value)
    Object.assign(shell.value, copyShell(globalShell.value));
}
const useDefaults = () => {
  compaction.value = structuredClone(defaults.value);
};
function setCompaction(enabled: boolean) {
  const template = snapshot.value?.config?.compaction ?? defaults.value;
  if (enabled && !template) {
    toast(
      tr('尚未配置压缩参数，请先在全局配置中设置。', 'Set compaction parameters in the global configuration first.'),
    );
    return;
  }
  compaction.value = enabled ? structuredClone(template) : null;
}

const busy = ref(false);
async function save() {
  const id = chat.sessionId.value;
  const current = snapshot.value;
  if (!id || !current || busy.value) return;
  const saved = JSON.parse(source.value);
  const desired = JSON.parse(draftValue());
  const accepted = (patch: Record<string, unknown>) => {
    Object.assign(saved, patch);
    if (chat.sessionId.value === id) source.value = JSON.stringify(saved);
  };
  if (
    running.value &&
    (execution.value !== saved.execution ||
      backgroundTools.value !== saved.backgroundTools ||
      JSON.stringify(tools.value) !== JSON.stringify(saved.tools) ||
      JSON.stringify(compaction.value) !== JSON.stringify(saved.compaction))
  ) {
    toast(savedLater());
    return;
  }
  busy.value = true;
  try {
    if (
      execution.value !== saved.execution ||
      backgroundTools.value !== saved.backgroundTools ||
      JSON.stringify(compaction.value) !== JSON.stringify(saved.compaction)
    ) {
      const next = await api.sessionUpdateConfig(
        id,
        {
          ...current.config,
          compaction: desired.compaction,
          run: { ...current.config.run, tools: desired.execution, background_tools_on_input: desired.backgroundTools },
        },
        current.revision,
      );
      chat.adoptSnapshot(id, next);
      accepted({
        compaction: desired.compaction,
        execution: desired.execution,
        backgroundTools: desired.backgroundTools,
      });
    }
    // After the config: switching tools rebuilds the session's tool list on the server.
    if (JSON.stringify(desired.tools) !== JSON.stringify(saved.tools)) {
      const next = await api.sessionSetTools(id, desired.tools);
      chat.adoptSnapshot(id, next);
      accepted({ tools: desired.tools });
    }
    if (desired.cwd !== saved.cwd) {
      const next = await api.sessionSetWorkingDirectory(id, desired.cwd);
      chat.adoptSnapshot(id, next);
      accepted({ cwd: desired.cwd });
    }
    const wanted = desired.shell;
    if (JSON.stringify(wanted) !== JSON.stringify(saved.shell)) {
      const next = await api.sessionSetShell(id, wanted);
      chat.adoptSnapshot(id, next);
      accepted({ shell: wanted });
    }
    if (chat.sessionId.value === id) {
      if (draftValue() === JSON.stringify(desired)) reset();
      toast(tr('会话设置已保存。', 'Session settings saved.'));
    }
  } catch (error) {
    showError({ title: tr('无法保存会话设置', 'Could not save session settings'), error });
  } finally {
    busy.value = false;
  }
}

// Context actions that used to live in the management window.
const confirmClear = ref(false);
watch(
  () => props.open,
  (open) => {
    if (!open) {
      confirmClear.value = false;
      extensionsOpen.value = false;
    }
  },
);
async function act(kind: 'compact' | 'clear') {
  const id = chat.sessionId.value;
  if (!id || busy.value) return;
  busy.value = true;
  try {
    if (kind === 'compact') {
      await api.sessionCompact(id);
    } else {
      await api.sessionClearContext(id);
      confirmClear.value = false;
      await chat.reload();
      toast(tr('已清空当前上下文，历史记录仍然保留。', 'Context cleared. History is kept.'));
    }
  } catch (error) {
    showError({
      title:
        kind === 'compact'
          ? tr('无法压缩上下文', 'Could not compact the context')
          : tr('无法清空上下文', 'Could not clear the context'),
      error,
    });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SessionPanelModal
    :embedded="embedded"
    :open="open"
    :sidebar="sidebar"
    :back-layer="sidebar || !isMobile"
    content-class="session-window session-settings-window"
    :title="tr('会话设置', 'Session settings')"
    :page="isMobile"
    @close="$emit('close')"
  >
    <p class="session-settings-intro">
      {{
        tr(
          '只影响这个会话。新建会话仍使用设置里的默认值。',
          'These apply to this session only. New sessions keep using the defaults from Settings.',
        )
      }}
    </p>

    <section class="set-section" v-if="snapshot">
      <header class="set-section-head session-model-row">
        <h3>{{ tr('模型', 'Model') }}</h3>
        <ModelEffortChip
          :model="selectionModel || '—'"
          :effort="selectionEffort || '—'"
          :disabled="selectionBusy || busy"
          :model-open="picker === 'model'"
          :effort-open="picker === 'effort'"
          @model="picker = 'model'"
          @effort="picker = 'effort'"
        />
      </header>
      <ModelSettings v-if="open && picker === 'model'" :session-id="snapshot.id" @close="picker = ''" />
      <ReasoningSettings v-if="open && picker === 'effort'" :session-id="snapshot.id" @close="picker = ''" />
    </section>
    <SessionInstructionsEditor v-if="snapshot && open" :key="snapshot.id" :session="snapshot" :locked="running" />

    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('上下文压缩', 'Context compaction') }}</h3>
        <p>
          {{
            tr(
              '对话接近上限时，把较早的内容压缩成摘要。',
              'Summarizes earlier turns as the conversation approaches its limit.',
            )
          }}
        </p>
      </header>
      <fieldset class="settings-form" :disabled="running || busy">
        <div class="set-card">
          <div class="set-row inline toggle-row">
            <span class="set-label"
              ><span>{{ tr('自动压缩', 'Compact automatically') }}</span
              ><small v-if="running">{{
                tr('运行结束后才能保存这项修改', 'Can be saved once the current run ends')
              }}</small></span
            ><SwitchRoot
              :model-value="!!compaction"
              :disabled="running || busy"
              class="cfg-switch"
              :aria-label="tr('自动压缩', 'Compact automatically')"
              @update:model-value="setCompaction"
              ><SwitchThumb class="cfg-switch-thumb"
            /></SwitchRoot>
          </div>
          <template v-if="compaction">
            <CompactionRows :value="compaction" inline show-compact />
          </template>
        </div>
      </fieldset>
      <button
        v-if="compaction && differsFromDefaults"
        type="button"
        class="btn ghost set-reset"
        :disabled="running || busy"
        @click="useDefaults"
      >
        <Icon name="refresh-cw" />{{ tr('使用全局默认值', 'Use the global defaults') }}
      </button>
      <div class="set-card context-actions">
        <div class="set-row inline">
          <span class="set-label"
            ><span>{{ tr('立即压缩', 'Compact now') }}</span
            ><small>{{ tr('现在就把较早的内容压缩成摘要', 'Summarize earlier turns right away') }}</small></span
          ><button type="button" class="btn" :disabled="busy || !snapshot?.config?.compaction" @click="act('compact')">
            {{ tr('压缩', 'Compact') }}
          </button>
        </div>
        <div class="set-row inline">
          <span class="set-label"
            ><span>{{ tr('清空上下文', 'Clear the context') }}</span
            ><small>{{
              tr('之后从空白上下文继续，历史记录保留', 'Continue from an empty context; history is kept')
            }}</small></span
          ><button type="button" class="btn danger" :disabled="busy" @click="confirmClear = true">
            {{ tr('清空', 'Clear') }}
          </button>
        </div>
      </div>
    </section>

    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('工具', 'Tools') }}</h3>
        <p>
          {{ tr('配置模型在这个会话里可以使用的工具。', 'Configure the tools the model can use in this session.') }}
        </p>
      </header>
      <fieldset class="settings-form" :disabled="running || busy">
        <div class="set-card">
          <ToolExecutionRow
            v-model="execution"
            :disabled="running || busy"
            :note="running ? savedLater() : undefined"
          />
          <ToolBackgroundRow v-model="backgroundTools" :disabled="running || busy" />
          <BuiltinToolSettings
            v-if="snapshot"
            v-model="tools"
            :disabled="running || busy"
            :note="running ? savedLater() : undefined"
          />
          <ToolSettingsEntry
            v-if="snapshot && extensionSwitchRows.length"
            :title="tr('扩展工具', 'Extension tools')"
            icon="tune"
            :disabled="running || busy"
            @click="extensionsOpen = true"
          />
        </div>
      </fieldset>
      <ToolSettingsDialog
        :open="extensionsOpen"
        :title="tr('扩展工具', 'Extension tools')"
        :disabled="running || busy"
        @close="extensionsOpen = false"
      >
        <ToolSwitchRows
          v-model="tools"
          :extension-rows="extensionSwitchRows"
          :search-available="searchAvailable"
          :disabled="running || busy"
          short-labels
        />
      </ToolSettingsDialog>
    </section>

    <section class="set-section">
      <header class="set-section-head"><h3>MCP</h3></header>
      <div class="set-card">
        <SwitchRow
          v-model="tools.mcp"
          :disabled="running || busy"
          :name="tr('MCP 服务器', 'MCP servers')"
          :hint="switchHint(tr('调用已配置的 MCP 服务器', 'Call the configured MCP servers'))"
        />
      </div>
    </section>
    <section class="set-section">
      <header class="set-section-head"><h3>Skill</h3></header>
      <div class="set-card">
        <SwitchRow
          v-model="tools.skills"
          :disabled="running || busy"
          name="Skill"
          :hint="switchHint(tr('查找和读取 Skill', 'Find and read skills'))"
        />
      </div>
    </section>

    <section class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('工作目录', 'Working directory') }}</h3>
        <p>
          {{
            tr(
              '影响后续命令；当前运行的进程保持原目录。',
              'Applies to subsequent commands; running processes keep their original directory.',
            )
          }}
        </p>
      </header>
      <div class="set-card">
        <div class="set-row stacked">
          <label class="set-label" for="session-working-directory">{{
            tr('服务器上的目录', 'Directory on the server')
          }}</label
          ><input id="session-working-directory" v-model="cwd" class="input" :disabled="busy" />
        </div>
      </div>
    </section>
    <section class="set-section">
      <header class="set-section-head">
        <h3>Shell</h3>
        <p>{{ tr('修改后从这个会话的下一条命令开始生效。', "Applies from this session's next command.") }}</p>
      </header>
      <div class="set-card">
        <ServerShellSettings
          v-model:following="followGlobal"
          :follow="tr('跟随全局设置', 'Follow the global setting')"
          :follow-note="shellName(globalShell)"
          :value="shell"
          :catalog="catalog"
        />
      </div>
    </section>

    <template v-if="sidebar" #actions>
      <span class="visually-hidden" role="status">{{
        dirty ? tr('有未保存的修改', 'Unsaved changes') : tr('没有未保存的修改', 'No unsaved changes')
      }}</span>
      <button
        type="button"
        class="btn ghost icon-only"
        :disabled="busy || !dirty"
        :aria-label="tr('放弃修改', 'Discard changes')"
        :title="tr('放弃修改', 'Discard changes')"
        @click="reset"
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        class="btn ghost icon-only"
        :class="{ 'settings-save-pending': dirty }"
        :disabled="busy || !dirty"
        :aria-label="tr('保存', 'Save')"
        :title="tr('保存', 'Save')"
        @click="save"
      >
        <Icon :name="busy ? 'loader-circle' : 'save'" :class="{ spin: busy }" />
      </button>
    </template>
    <template v-if="!sidebar" #footer>
      <span class="session-settings-status">{{
        dirty ? tr('有未保存的修改', 'Unsaved changes') : tr('没有未保存的修改', 'No unsaved changes')
      }}</span>
      <button type="button" class="btn ghost" :disabled="busy || !dirty" @click="reset">
        {{ tr('放弃', 'Discard') }}
      </button>
      <button type="button" class="btn primary" :disabled="busy || !dirty" @click="save">
        <Icon :name="busy ? 'loader-circle' : 'save'" :class="{ spin: busy }" />{{ tr('保存', 'Save') }}
      </button>
    </template>
  </SessionPanelModal>
  <Modal
    compact
    :open="confirmClear"
    :dismissable="!busy"
    :title="tr('清空当前上下文？', 'Clear the current context?')"
    @close="confirmClear = false"
  >
    <p>
      {{
        tr(
          '模型之后看不到之前的对话内容，历史记录仍然保留并可以搜索。',
          'The model will no longer see earlier turns. History stays available and searchable.',
        )
      }}
    </p>
    <template #footer
      ><button class="btn ghost" :disabled="busy" @click="confirmClear = false">{{ tr('取消', 'Cancel') }}</button
      ><button class="btn danger" :disabled="busy" @click="act('clear')">{{ tr('清空', 'Clear') }}</button></template
    >
  </Modal>
</template>

<style>
.session-model-row {
  display: flex;
  align-items: center;
  gap: 14px;
}
.modal-card.session-settings-window:not(.modal-page):not(.modal-sheet) {
  width: min(92vw, 30rem);
}
.btn.ghost.settings-save-pending {
  color: var(--accent);
}
.session-settings-intro {
  margin: 0 0 18px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--fg-subtle);
}
.session-settings-window .set-number input {
  width: 11ch;
}
@media (max-width: 599px) {
  .session-settings-window .set-number input {
    width: 9ch;
  }
  .session-settings-window .set-number {
    gap: 8px;
  }
}
.session-settings-window .context-actions {
  margin-top: 12px;
}
.session-settings-window .context-actions .btn {
  min-width: 64px;
}
.session-settings-window .set-reset {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--fg-muted);
}
.session-settings-window .set-reset .icon {
  width: 13px;
  height: 13px;
}
.session-settings-window .modal-foot {
  align-items: center;
}
.session-settings-status {
  margin-right: auto;
  font-size: 12px;
  color: var(--fg-subtle);
}
.session-settings-window .modal-foot .btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.session-settings-window .modal-foot .icon {
  width: 15px;
  height: 15px;
}
</style>
