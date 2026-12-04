<script setup lang="ts">
import { computed } from 'vue';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import { tr } from '../../core/i18n/tr.ts';
import { respondBusy, type BusyDeletePrompt } from './busyDeletion.ts';
const props = defineProps<{ prompt: BusyDeletePrompt }>();
const count = computed(() => props.prompt.targets.length);
const kinds = computed(() => ({
  run: { icon: 'play', label: tr('回合', 'Run') },
  task: { icon: 'tasks', label: tr('任务', 'Task') },
  terminal: { icon: 'terminal', label: tr('终端', 'Terminal') },
  browser: { icon: 'browser', label: tr('浏览器', 'Browser') },
}));
</script>
<template>
  <Modal
    compact
    :open="true"
    content-class="busy-delete-dialog"
    :title="
      prompt.batch
        ? tr(`${count} 个会话仍在运行`, `${count} ${count === 1 ? 'session is' : 'sessions are'} still running`)
        : tr('会话仍在运行', 'Session is still running')
    "
    @close="respondBusy(prompt, false)"
  >
    <p v-if="prompt.batch && prompt.succeeded">
      {{
        tr(
          `已删除 ${prompt.succeeded} 个会话。`,
          `Deleted ${prompt.succeeded} ${prompt.succeeded === 1 ? 'session' : 'sessions'}.`,
        )
      }}
    </p>
    <ul class="busy-sessions">
      <li v-for="t in prompt.targets" :key="t.id">
        <strong>{{ t.name || t.id }}</strong>
        <div v-for="(e, i) in t.entries" :key="i" class="busy-entry">
          <Icon :name="kinds[e.kind].icon" :size="14" /><span>{{ kinds[e.kind].label }} · {{ e.label }}</span>
        </div>
        <small v-if="t.extra">{{ tr(`另有 ${t.extra} 项`, `+${t.extra} more`) }}</small>
      </li>
    </ul>
    <p>
      {{
        tr(
          '停止并删除会中断上列工作；即使删除失败，已停止的工作也不会恢复。',
          'Stopping and deleting interrupts the work listed above. Stopped work will not resume even if deletion fails.',
        )
      }}
    </p>
    <template #footer
      ><button class="btn ghost" @click="respondBusy(prompt, false)">
        {{ prompt.batch ? tr('稍后', 'Later') : tr('取消', 'Cancel') }}</button
      ><button class="btn danger solid" @click="respondBusy(prompt, true)">
        {{
          prompt.batch
            ? tr(`停止并删除这 ${count} 个`, `Stop and delete ${count}`)
            : tr('停止并删除', 'Stop and delete')
        }}
      </button></template
    >
  </Modal>
</template>
<style scoped>
.busy-sessions {
  list-style: none;
  padding: 0;
  margin: 0 0 12px;
  max-height: 40dvh;
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}
li + li {
  margin-top: 8px;
}
.busy-entry {
  display: flex;
  align-items: baseline;
  gap: 6px;
  color: var(--fg-muted);
}
.busy-entry svg {
  flex: none;
  align-self: center;
}
</style>
