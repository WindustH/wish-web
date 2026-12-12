<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { configSnapshot } from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import type { ScriptPermissions } from '../../core/sessionExecutionTypes.ts';
import ToolSettingsDialog from './ToolSettingsDialog.vue';

const props = defineProps<{ open: boolean; shell: boolean; dataDir?: string; disabled?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const model = defineModel<ScriptPermissions>({ required: true });
const path = ref('');
// The new-session editor only loads /defaults. Resolve its data directory on
// demand, never from the client's cwd or a similarly named user directory.
const loadedDir = ref<string>();
const loading = ref(false);
watch(
  () => [props.open, props.dataDir] as const,
  async ([open, dataDir], _, cleanup) => {
    path.value = '';
    loadedDir.value = undefined;
    loading.value = false;
    if (!open || dataDir) return;
    const request = new AbortController();
    cleanup(() => request.abort());
    loading.value = true;
    try {
      const snapshot = await configSnapshot({ signal: request.signal });
      if (!request.signal.aborted) loadedDir.value = snapshot.config.data_dir;
    } catch {
      // Manual grants remain editable even when the configuration is unavailable.
    } finally {
      if (!request.signal.aborted) loading.value = false;
    }
  },
  { immediate: true },
);
function normalize(value: string) {
  return value
    .replace(/\/\.(?=\/|$)/g, '')
    .replace(/\/+$/, '')
    .replace(/\/{2,}/g, '/');
}
const memoryPath = computed(() => {
  const dir = props.dataDir ?? loadedDir.value;
  if (!dir?.startsWith('/') || dir.split('/').includes('..')) return;
  return normalize(dir) + '/memory';
});
// This is the existing allowlist grant, not a second source of authority.
const memoryIndex = computed(() =>
  model.value.directories.findIndex((dir) => normalize(dir.path) === memoryPath.value),
);
const full = computed(() => model.value.directories.length >= 32);
const actions = computed(() => [
  tr('列出', 'List'),
  tr('搜索', 'Find'),
  tr('读取', 'Read'),
  tr('新建', 'New'),
  tr('修改', 'Edit'),
  tr('删除', 'Delete'),
]);
const roots = ['blobs', 'shell', 'workspace'] as const;
type Target = (typeof roots)[number] | 'memory' | number;
const rows = computed(() => [
  ...roots.map((key) => ({ key, label: `/${key}`, mask: model.value[key] })),
  { key: 'memory' as const, label: '$WISH_MEMORY', mask: model.value.directories[memoryIndex.value]?.permissions ?? 0 },
  ...model.value.directories.flatMap((dir, key) =>
    key === memoryIndex.value ? [] : [{ key, label: dir.path, mask: dir.permissions }],
  ),
]);
const memoryLocked = computed(() => !memoryPath.value || (memoryIndex.value < 0 && full.value));
function toggle(key: Target, bit: number) {
  if (props.disabled) return;
  const p = model.value;
  if (key === 'memory') {
    if (memoryLocked.value || !memoryPath.value) return;
    const index = memoryIndex.value;
    if (index < 0) {
      model.value = { ...p, directories: [...p.directories, { path: memoryPath.value, permissions: bit }] };
      return;
    }
    if (p.directories[index]!.permissions === bit) return remove(index);
    key = index;
  }
  model.value =
    typeof key === 'number'
      ? {
          ...p,
          directories: p.directories.map((dir, i) =>
            i === key ? { ...dir, permissions: dir.permissions ^ bit } : dir,
          ),
        }
      : { ...p, [key]: p[key] ^ bit };
}
function remove(index: number) {
  model.value = { ...model.value, directories: model.value.directories.filter((_, i) => i !== index) };
}
const normalized = computed(() => normalize(path.value.trim()));
const valid = computed(() => {
  const v = normalized.value;
  return (
    v.startsWith('/') &&
    v !== memoryPath.value &&
    !v.split('/').some((part) => part === '..' || part === '.') &&
    !/^\/(dev|proc|sys)(\/|$)/.test(v) &&
    !model.value.directories.some((dir) => (dir.path + '/').startsWith(v + '/') || (v + '/').startsWith(dir.path + '/'))
  );
});
function add() {
  if (!valid.value || full.value || props.disabled) return;
  model.value = {
    ...model.value,
    directories: [...model.value.directories, { path: normalized.value, permissions: 7 }],
  };
  path.value = '';
}
</script>
<template>
  <ToolSettingsDialog
    :open="open"
    :title="tr('脚本权限', 'Script permissions')"
    :disabled="disabled"
    @close="emit('close')"
  >
    <div class="permissions">
      <p>
        {{
          shell
            ? tr(
                'Shell 已开启，不受以下限制。关闭后使用 JavaScript。',
                'Shell is on and is not restricted by these settings. Turn it off to enable JavaScript.',
              )
            : tr(
                'Shell 已关闭。命令通过 JavaScript 调用，工具仍可直接调用。',
                'Shell is off. Commands run through JavaScript; tools remain directly callable.',
              )
        }}
      </p>
      <p>
        {{
          tr(
            'workspace 仅限当前会话。搜索内容需读取，递归搜索还需列出。',
            'Workspace is private to the session, not a custom working directory. Content search needs Read, plus List for recursive search.',
          )
        }}
      </p>
      <section v-for="row in rows" :key="row.key" class="grant" :data-root="row.label">
        <header>
          <code>{{ row.label }}</code><button
            v-if="typeof row.key === 'number'"
            type="button"
            class="btn"
            @click="remove(row.key)"
          >
            {{ tr('移除', 'Remove') }}</button
          ><button
            v-else-if="row.key === 'memory' && memoryIndex >= 0 && !row.mask"
            type="button"
            class="btn"
            @click="remove(memoryIndex)"
          >
            {{ tr('移除空授权', 'Remove empty grant') }}
          </button>
          <small v-else-if="row.key === 'memory'">{{ tr('跨会话共享', 'Shared across sessions') }}</small>
          <small v-else-if="row.key !== 'workspace'">{{ tr('只读', 'Read only') }}</small>
        </header>
        <p v-if="row.key === 'memory' && memoryLocked">
          {{
            loading
              ? tr('正在获取目录…', 'Resolving directory…')
              : !memoryPath
                ? tr(
                    '无法确定服务器的绝对路径，请用白名单管理。',
                    'Absolute server path unavailable. Use the allowlist instead.',
                  )
                : tr('白名单已满，请先移除一个目录。', 'Allowlist full. Remove a directory first.')
          }}
        </p>
        <div class="bits">
          <label v-for="(action, i) in actions" :key="i">
            <span>{{ action }}</span>
            <input
              type="checkbox"
              :aria-label="`${row.label} ${action}`"
              :disabled="
                disabled ||
                (row.key === 'memory' && memoryLocked) ||
                (i >= 3 && (row.key === 'blobs' || row.key === 'shell'))
              "
              :checked="!!(row.mask & (1 << i))"
              @change="toggle(row.key, 1 << i)"
            />
          </label>
        </div>
      </section>
      <section class="grant">
        <header>
          {{ tr('目录白名单', 'Allowed directories') }}<small>{{ model.directories.length }} / 32</small>
        </header>
        <p>
          {{
            tr(
              '仅添加可信目录，默认只读，不跟随符号链接。授权共享记忆占一个名额。其他 Wish 数据和系统特殊目录不可授权。',
              'Only add trusted directories. Grants start read-only. Shared memory uses one slot. Symlinks, other Wish data and special system paths are excluded.',
            )
          }}
        </p>
        <div class="add">
          <input
            v-model="path"
            class="input"
            placeholder="/home/user/project"
            :aria-label="tr('目录绝对路径', 'Absolute directory path')"
            @keydown.enter.stop.prevent="add"
          /><button type="button" class="btn" :disabled="!valid || full" @click="add">
            {{ tr('添加', 'Add') }}
          </button>
        </div>
        <p v-if="normalized === memoryPath">{{ tr('请在上方的 $WISH_MEMORY 中设置。', 'Use $WISH_MEMORY above.') }}</p>
        <p v-else-if="path && !valid">
          {{ tr('请输入不与已有目录重叠的绝对路径。', 'Enter a non-overlapping absolute directory path.') }}
        </p>
      </section>
    </div>
  </ToolSettingsDialog>
</template>
<style scoped>
.permissions {
  padding: 10px 14px;
  min-width: 0;
  font-size: 14px;
}
p,
small {
  color: var(--fg-muted);
  font-size: 12px;
  line-height: 1.55;
  margin: 4px 0 8px;
}
.grant {
  border-top: 1px solid var(--line);
  padding: 8px 0 4px;
}
header,
.add {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
code {
  overflow-wrap: anywhere;
}
small,
.btn {
  flex: none;
  margin: 0;
}
.add input {
  flex: 1;
  min-width: 0;
}
.bits {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  margin: 2px -5px 0;
}
.bits label {
  display: grid;
  justify-items: center;
  gap: 3px;
  overflow-wrap: anywhere;
  font-size: 12px;
  color: var(--fg-muted);
  padding: 3px 0 6px;
  cursor: pointer;
}
.bits input {
  margin: 0;
  height: 17px;
  width: 17px;
  accent-color: var(--accent);
}
</style>
