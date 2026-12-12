<script setup lang="ts">
// The MCP servers sessions can call from their shell, edited in the settings draft.
import { computed, ref, toRef } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import ToolAccessLink from './ToolAccessLink.vue';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import SelectField from '../../domain/providers/SelectField.vue';
import McpServer from './McpServer.vue';
import type { McpServerConfig, SettingsConfig } from '../../core/configTypes.ts';
import { mcpServers, type McpServerStatus } from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import { useStatuses } from './useStatuses.ts';

const props = defineProps<{
  config: SettingsConfig;
  providers: { value: string; label: string; brand?: string }[];
  save: () => Promise<boolean>;
  busy: boolean;
  dirty: boolean;
  revision: string;
}>();

const servers = computed<Record<string, McpServerConfig>>(() => props.config.mcp?.servers ?? {});
// A save may close instances or change servers, so they are read again after one.
const { statuses, known, refresh } = useStatuses(
  mcpServers,
  (list: McpServerStatus[]) => list,
  toRef(props, 'revision'),
);

const adding = ref(false);
const newName = ref('');
const newTransport = ref<'stdio' | 'http'>('stdio');
const opened = ref('');
const nameProblem = computed(() => {
  const name = newName.value.trim();
  if (!name) return '';
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return tr('只能使用字母、数字、- 和 _', 'Letters, digits, - and _ only');
  if (servers.value[name]) return tr('已有同名服务器', 'A server has this name');
  return '';
});
const transports = [
  {
    value: 'stdio',
    label: tr('本地程序', 'Local program'),
    description: tr('在这台机器上启动，例如 npx、uvx', 'Started on this machine, such as npx or uvx'),
  },
  { value: 'http', label: tr('远程服务', 'Remote server'), description: tr('通过网址连接', 'Reached by URL') },
];
function startAdding() {
  newName.value = '';
  newTransport.value = 'stdio';
  adding.value = true;
}
function add() {
  const name = newName.value.trim();
  if (!name || nameProblem.value) return;
  const common = { enabled: true, proxy_enabled: true, scope: 'session' as const, idle_timeout: 1800, timeout: 300 };
  props.config.mcp ??= { servers: {} };
  servers.value[name] =
    newTransport.value === 'stdio'
      ? { ...common, transport: 'stdio', command: '', args: [], env: {} }
      : { ...common, transport: 'http', url: '', headers: {} };
  opened.value = name;
  adding.value = false;
}
</script>

<template>
  <ToolAccessLink :tools="config.defaults.tools" target="mcp" />
  <section class="set-section" data-setting="servers">
    <header class="set-section-head">
      <h3>{{ tr('MCP 服务器', 'MCP servers') }}</h3>
    </header>
    <div class="settings-resource-list mcp-list">
      <McpServer
        v-for="(server, id) in servers"
        :key="id"
        :id="String(id)"
        :value="server"
        :status="statuses[id]"
        :status-known="known"
        :providers="providers"
        :initially-open="id === opened"
        :save="save"
        :dirty="dirty"
        :busy="busy"
        @remove="delete servers[id]"
        @checked="refresh"
      />
      <p v-if="!Object.keys(servers).length" class="provider-list-empty mcp-empty">
        {{ tr('还没有 MCP 服务器。', 'No MCP servers yet.') }}
      </p>
      <button type="button" class="provider-add" :disabled="busy" @click="startAdding">
        <span class="provider-add-icon"><Icon name="plus" /></span
        ><span>{{ tr('添加 MCP 服务器', 'Add MCP server') }}</span>
      </button>
    </div>
  </section>
  <SettingsPage
    compact
    force-dialog
    :open="adding"
    :title="tr('添加 MCP 服务器', 'Add MCP server')"
    @close="adding = false"
  >
    <form class="mcp-add" @submit.prevent="add">
      <label class="mcp-add-field"
        >{{ tr('名称', 'Name')
        }}<input
          class="input"
          v-model="newName"
          placeholder="context7"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
        /><small :class="{ problem: nameProblem }">{{
          nameProblem || tr('模型用 wish mcp call 名称/工具 调用它', 'The model calls it as wish mcp call name/tool')
        }}</small></label
      >
      <div class="mcp-add-field">
        {{ tr('连接方式', 'Transport') }}<SelectField segmented v-model="newTransport" :options="transports" />
      </div>
    </form>
    <template #footer
      ><button class="btn" @click="adding = false">{{ tr('取消', 'Cancel') }}</button
      ><button class="btn primary" :disabled="!newName.trim() || !!nameProblem" @click="add">
        {{ tr('添加', 'Add') }}
      </button></template
    >
  </SettingsPage>
</template>

<style scoped>
.mcp-add {
  display: grid;
  gap: 16px;
}
.mcp-add-field {
  display: grid;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--fg);
}
.mcp-add-field small {
  font-weight: 400;
  font-size: 12px;
  color: var(--fg-subtle);
}
.mcp-add-field small.problem {
  color: var(--err);
}
</style>
