<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import type { ScriptPermissions } from '../../core/sessionExecutionTypes.ts';
import ToolSettingsDialog from './ToolSettingsDialog.vue';

const props = defineProps<{ open: boolean; shell: boolean; disabled?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const model = defineModel<ScriptPermissions>({ required: true });
const path = ref('');
watch(
  () => props.open,
  () => {
    path.value = '';
  },
);
const actions = computed(() => [
  tr('列出', 'List'),
  tr('搜索', 'Find'),
  tr('读取', 'Read'),
  tr('新建', 'New'),
  tr('修改', 'Edit'),
  tr('删除', 'Delete'),
]);
const roots = ['blobs', 'shell', 'workspace'] as const;
type Target = (typeof roots)[number] | number;
const rows = computed(() => [
  ...roots.map((key) => ({ key, label: `/${key}`, mask: model.value[key] })),
  ...model.value.directories.map((dir, key) => ({ key, label: dir.path, mask: dir.permissions })),
]);
function toggle(key: Target, bit: number) {
  const p = model.value;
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
const normalized = computed(() =>
  path.value
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/{2,}/g, '/'),
);
const valid = computed(() => {
  const v = normalized.value;
  return (
    v.startsWith('/') &&
    !v.split('/').some((part) => part === '..' || part === '.') &&
    !/^\/(dev|proc|sys)(\/|$)/.test(v) &&
    !model.value.directories.some((dir) => (dir.path + '/').startsWith(v + '/') || (v + '/').startsWith(dir.path + '/'))
  );
});
function add() {
  if (!valid.value || model.value.directories.length >= 32 || props.disabled) return;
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
                '当前已开启 Shell，以下限制不适用于 Shell。关闭 Shell 后自动启用 JavaScript。',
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
            'workspace 是会话专属目录，不是自定义工作目录。内容搜索需要读取权限，递归搜索还需列出权限。',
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
          ><small v-else-if="row.key !== 'workspace'">{{ tr('只读', 'Read only') }}</small>
        </header>
        <div class="bits">
          <label v-for="(action, i) in actions" :key="i">
            <span>{{ action }}</span>
            <input
              type="checkbox"
              :aria-label="`${row.label} ${action}`"
              :disabled="disabled || (i >= 3 && (row.key === 'blobs' || row.key === 'shell'))"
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
              '仅添加可信的宿主机目录。新增默认只读，不跟随符号链接，不能授权 Wish 数据目录或系统特殊目录。',
              'Only allow trusted host directories. New entries are read-only. Symlinks, Wish data and special system directories are excluded.',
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
          /><button type="button" class="btn" :disabled="!valid || model.directories.length >= 32" @click="add">
            {{ tr('添加', 'Add') }}
          </button>
        </div>
        <p v-if="path && !valid">
          {{ tr('请输入不与已有目录重叠的绝对路径。', 'Enter a non-overlapping absolute directory path.') }}
        </p>
      </section>
    </div>
  </ToolSettingsDialog>
</template>
<style scoped>
.permissions {
  padding: 14px 16px;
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
  padding: 12px 0 4px;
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
  margin: 6px -5px 0;
}
.bits label {
  display: grid;
  justify-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--fg-muted);
  padding: 5px 0 8px;
  cursor: pointer;
}
.bits input {
  height: 17px;
  width: 17px;
  accent-color: var(--accent);
}
</style>
