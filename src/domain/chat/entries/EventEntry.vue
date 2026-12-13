<script setup lang="ts">
import { computed } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
import { fmtDateTime } from '../../../core/util/fmt.ts';
import Icon from '../../../ui/components/Icon.vue';

const props = defineProps<{ kind?: string; wake?: boolean; text?: string; at?: number }>();
// Keep protocol names and untrusted payloads out of the collapsed transcript.
const label = computed(() => {
  switch (props.kind) {
    case 'external.received':
      return tr('外部事件', 'External event');
    case 'timer.fired':
      return tr('定时器', 'Timer');
    case 'custom.emitted':
      return tr('自定义事件', 'Custom event');
    case 'session.created':
      return tr('新建会话', 'Session created');
    case 'message.user.created':
      return tr('用户消息', 'User message');
    case 'task.completed':
      return tr('任务完成', 'Task completed');
    case 'task.failed':
      return tr('任务失败', 'Task failed');
    case 'task.timeout':
      return tr('任务超时', 'Task timed out');
    case 'task.cancelled':
      return tr('任务取消', 'Task cancelled');
    case 'run.completed':
      return tr('运行完成', 'Run completed');
    case 'run.failed':
      return tr('运行失败', 'Run failed');
    case 'run.interrupted':
      return tr('运行中断', 'Run interrupted');
    default:
      return tr('其他事件', 'Other event');
  }
});
</script>

<template>
  <details class="event-input" :class="{ wake }">
    <summary>
      <Icon class="event-icon" :name="wake ? 'bell' : 'context'" :size="15" />
      <span class="event-mode">{{ wake ? tr('自动唤醒', 'Wake-up') : tr('事件上下文', 'Context') }}</span>
      <span class="event-type">{{ label }}</span>
      <Icon class="event-chevron" name="chevron-down" :size="14" />
    </summary>
    <div class="event-detail">
      <div class="event-meta">
        <code>{{ kind }}</code>
        <time v-if="at">{{ fmtDateTime(at) }}</time>
      </div>
      <pre>{{ text }}</pre>
    </div>
  </details>
</template>

<style scoped>
.event-input {
  min-width: 0;
  padding-block: 2px 8px;
  font: 400 13px/1.5 var(--font);
  color: var(--fg-subtle);
}
summary {
  display: flex;
  align-items: center;
  gap: 7px;
  width: fit-content;
  max-width: 100%;
  min-height: 32px;
  padding: 5px 9px 5px 11px;
  border-radius: 16px;
  background: color-mix(in srgb, var(--fg) 5%, transparent);
  list-style: none;
  cursor: pointer;
  transition: background var(--dur-fast);
}
summary::-webkit-details-marker {
  display: none;
}
summary:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
@media (hover: hover) {
  summary:hover {
    background: var(--bg-hover);
  }
}
.event-icon,
.event-chevron {
  flex: none;
}
.wake .event-icon {
  color: var(--accent);
}
.event-mode {
  color: var(--fg-muted);
  font-weight: 500;
  flex: none;
}
.event-type {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-wrap: anywhere;
}
.event-type::before {
  content: '';
  flex: none;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--fg-faint);
}
.event-input[open] .event-chevron {
  transform: rotate(180deg);
}
@media (prefers-reduced-motion: no-preference) {
  .event-chevron {
    transition: transform var(--dur-fast) var(--ease-out);
  }
}
.event-detail {
  margin-block: 8px 4px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-raised);
  overflow-wrap: anywhere;
  user-select: text;
  -webkit-user-select: text;
}
.event-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 8px 12px;
  font-size: 12px;
  border-bottom: 1px solid var(--line);
}
code,
pre {
  font-family: var(--mono);
  color: var(--fg-muted);
}
pre {
  margin: 0;
  padding: 12px;
  font-size: 12px;
  line-height: 1.65;
  white-space: pre-wrap;
}
</style>
