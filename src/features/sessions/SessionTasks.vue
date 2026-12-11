<script setup lang="ts">
import type { SessionPanel } from './sidebarViews.ts';
import SessionSubagents from './SessionSubagents.vue';
import type { ChildRow } from '../../core/state/subagents.ts';
import { sessionTitle } from '../../core/state/sessionsSlice.ts';
import type { SessionView } from '../../core/api/projections.ts';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import Hint from '../../ui/components/Hint.vue';
import SelectField from '../../ui/components/SelectField.vue';
import CopyButton from '../../ui/components/CopyButton.vue';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useVisitHistory } from '../../ui/composables/useVisitHistory.ts';
import { useBackLayer } from '../../ui/composables/useBackLayer.ts';
import { useTaskViews } from './taskViews.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import {
  removeTask,
  sessionTasks,
  startBackgroundTask,
  taskOutput,
  terminateTask,
  writeTaskInput,
  type BackgroundTask,
} from '../../core/api/tasks.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { fmtBytes, fmtDateTime, relTime } from '../../core/util/fmt.ts';
import { toast } from '../../ui/toast.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';

const OUTPUT_CHUNK = 65536;
const SessionTerminal = defineAsyncComponent(() => import('./SessionTerminal.vue'));
const props = withDefaults(
  defineProps<{
    snapshot?: SessionView | null;
    commandTab?: 'background' | 'terminal' | 'subagents';
    selectedTaskId?: string;
    session: string;
    open: boolean;
    active?: boolean;
    mobile: boolean;
    embedded?: boolean;
    headerActions?: HTMLElement;
    showHeaderActions?: boolean;
  }>(),
  {
    active: undefined,
  },
);
const emit = defineEmits<{
  close: [];
  openingChild: [id: string];
  navigate: [view: SessionPanel];
  count: [count: number];
}>();
const parentActive = usePageActivity();
const visible = useDocumentVisible();
const active = computed(() => props.open && parentActive.value && visible.value);
const tasks = ref<BackgroundTask[]>([]);
const runningCount = computed(() => tasks.value.filter((task) => task.process.status === 'running').length);
const { saved } = useTaskViews(
  () => props.session,
  () => props.snapshot?.children,
  () => runningCount.value,
);
const ReadOnlyTranscript = defineAsyncComponent(() => import('./ReadOnlyTranscript.vue'));
const childPreview = ref<ChildRow>();
const showingChildren = computed(() => props.open && parentActive.value && saved.value.tab === 'subagents');
watch(
  [showingChildren, () => props.session],
  () => {
    childPreview.value = undefined;
  },
  { flush: 'sync' },
);
const terminalMounted = ref(saved.value.tab === 'terminal');
watch(
  () => saved.value.tab,
  (tab) => {
    if (tab === 'terminal') terminalMounted.value = true;
  },
);
const filter = ref<'all' | 'running' | 'finished'>('all');
const query = ref('');
const launchOpen = ref(false);
watch(
  () => props.commandTab,
  (tab) => {
    if (!tab) return;
    saved.value.tab = tab;
    if (tab === 'background' && !props.embedded && !props.selectedTaskId) {
      saved.value.selected = '';
      launchOpen.value = false;
    }
  },
  { immediate: true },
);
watch(
  () => props.selectedTaskId,
  (taskId) => {
    if (!taskId) return;
    saved.value.tab = 'background';
    saved.value.selected = taskId;
    launchOpen.value = false;
  },
  { immediate: true },
);
const launchCommand = ref('');
const launchInput = ref<HTMLInputElement>();
const launching = ref(false);
const launchError = ref('');
const removingIds = ref(new Set<string>());
const clearingFinished = ref(false);

const finishedTasks = computed(() => tasks.value.filter((task) => task.process.status !== 'running'));
const sortedTasks = computed(() =>
  [...tasks.value].sort((a, b) => {
    const aRun = a.process.status === 'running' ? 1 : 0;
    const bRun = b.process.status === 'running' ? 1 : 0;
    if (aRun !== bRun) return bRun - aRun;
    return b.started_at - a.started_at || b.task_id.localeCompare(a.task_id);
  }),
);
const filteredTasks = computed(() => {
  const q = query.value.trim().toLowerCase();
  return sortedTasks.value.filter((task) => {
    if (filter.value === 'running' && task.process.status !== 'running') return false;
    if (filter.value === 'finished' && task.process.status === 'running') return false;
    if (q && !task.command.toLowerCase().includes(q) && !task.task_id.toLowerCase().includes(q)) return false;
    return true;
  });
});
const visibleRunning = computed(() => filteredTasks.value.filter((task) => task.process.status === 'running'));
const visibleFinished = computed(() => filteredTasks.value.filter((task) => task.process.status !== 'running'));
const showGroups = computed(
  () => filter.value === 'all' && visibleRunning.value.length > 0 && visibleFinished.value.length > 0,
);
const current = computed(() => tasks.value.find((task) => task.task_id === saved.value.selected));

const loaded = ref(false);
const loading = ref(false);
const error = ref('');
const outputError = ref('');
const output = ref('');
const outputBytes = ref(0);
const windowStart = ref(0);
const outputLimit = ref(OUTPUT_CHUNK);
const loadingEarlier = ref(false);
const wrapOutput = ref(true);
const followTail = ref(true);
const revision = ref(0);
const outputBox = ref<HTMLElement>();
const terminating = ref(false);
const actionError = ref('');
const stdinText = ref('');
const sendingInput = ref(false);
const now = ref(Date.now());

watch(
  [() => active.value && saved.value.tab === 'background' && runningCount.value > 0],
  ([tick], _, cleanup) => {
    if (!tick) return;
    now.value = Date.now();
    const id = setInterval(() => {
      now.value = Date.now();
    }, 1000);
    cleanup(() => clearInterval(id));
  },
  { immediate: true },
);

watch([() => props.session, () => saved.value.selected], () => {
  actionError.value = '';
  stdinText.value = '';
  outputLimit.value = OUTPUT_CHUNK;
  followTail.value = true;
});

function formatElapsed(startedAt: number) {
  const seconds = Math.max(0, Math.floor((now.value - startedAt) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

function taskTone(task: BackgroundTask): 'running' | 'ok' | 'err' | 'warn' {
  const { status, exit_code } = task.process;
  if (status === 'running') return 'running';
  if (status === 'exited' && exit_code === 0) return 'ok';
  if (status === 'exited' || status === 'killed') return 'err';
  return 'warn';
}

function taskIcon(task: BackgroundTask) {
  const tone = taskTone(task);
  if (tone === 'running') return 'loader-circle';
  if (tone === 'ok') return 'check';
  if (tone === 'err') return 'circle-x';
  return 'triangle-alert';
}

const label = (task: BackgroundTask) =>
  ({
    running: tr('运行中', 'Running'),
    exited: task.process.exit_code === 0 ? tr('已完成', 'Completed') : tr('执行失败', 'Failed'),
    killed: tr('已终止', 'Terminated'),
    interrupted: tr('已中断', 'Interrupted'),
    unknown: tr('状态未知', 'Unknown'),
  })[task.process.status] ?? task.process.status;

function exitChip(task: BackgroundTask) {
  if (task.process.exit_code !== null) return `exit ${task.process.exit_code}`;
  if (task.process.term_signal !== null) return `sig ${task.process.term_signal}`;
  return '';
}

function commandSummary(command: string) {
  return command.replace(/\s+/g, ' ').trim();
}

const visit = useVisitHistory(
  () => props.open && props.mobile && saved.value.tab === 'background' && props.session,
  () => [saved.value.selected, launchOpen.value],
);
function openTask(id: string, submitted = false) {
  const previous = saved.value.selected,
    form = launchOpen.value;
  visit.go(
    () => {
      if (submitted) launchOpen.value = false;
      saved.value.selected = id;
    },
    () => {
      saved.value.selected = previous;
      launchOpen.value = form;
    },
  );
}
function toggleLaunch() {
  if (launchOpen.value) launchOpen.value = false;
  else
    visit.go(
      () => {
        launchOpen.value = true;
      },
      () => {
        launchOpen.value = false;
      },
    );
  launchError.value = '';
  if (launchOpen.value) void nextTick(() => launchInput.value?.focus());
}

async function launch(commandText?: string) {
  const cmd = (commandText ?? launchCommand.value).trim();
  if (!cmd || launching.value) return;
  const session = props.session;
  launching.value = true;
  launchError.value = '';
  try {
    const result = await startBackgroundTask(session, cmd);
    if (props.session !== session) return;
    if (!commandText) launchCommand.value = '';
    const id = result.task_id ?? result.execution_id;
    revision.value++;
    if (id) openTask(id, !commandText);
    else if (!commandText) launchOpen.value = false;
  } catch (cause) {
    const message = describeError(cause).message;
    if (commandText) actionError.value = message;
    else launchError.value = message;
  } finally {
    launching.value = false;
  }
}

async function terminate(mode: 'graceful' | 'force') {
  const task = current.value;
  if (!task || task.process.status !== 'running' || terminating.value) return;
  const session = props.session;
  terminating.value = true;
  actionError.value = '';
  try {
    const result = await terminateTask(session, task.task_id, mode);
    if (props.session !== session) return;
    const listed = tasks.value.find((item) => item.task_id === task.task_id);
    if (listed) listed.process = result.process;
    revision.value++;
  } catch (cause) {
    if (props.session === session && saved.value.selected === task.task_id)
      actionError.value = describeError(cause).message;
  } finally {
    terminating.value = false;
  }
}

async function deleteTask(task: BackgroundTask) {
  if (task.process.status === 'running' || removingIds.value.has(task.task_id)) return;
  const session = props.session;
  const snapshot = [...tasks.value];
  const wasSelected = saved.value.selected === task.task_id;
  removingIds.value = new Set(removingIds.value).add(task.task_id);
  tasks.value = tasks.value.filter((item) => item.task_id !== task.task_id);
  if (wasSelected) saved.value.selected = '';
  try {
    await removeTask(session, task.task_id);
  } catch (cause) {
    if (props.session === session) {
      tasks.value = snapshot;
      if (wasSelected) saved.value.selected = task.task_id;
    }
    toast(describeError(cause).message, { tone: 'error' });
  } finally {
    const next = new Set(removingIds.value);
    next.delete(task.task_id);
    removingIds.value = next;
  }
}

async function clearFinished() {
  const targets = finishedTasks.value.filter((task) => !removingIds.value.has(task.task_id));
  if (!targets.length || clearingFinished.value) return;
  const session = props.session;
  const ids = new Set(targets.map((task) => task.task_id));
  clearingFinished.value = true;
  const before = [...tasks.value];
  tasks.value = tasks.value.filter((task) => !ids.has(task.task_id));
  let failed = 0;
  try {
    for (const task of targets) {
      if (props.session !== session) return;
      try {
        await removeTask(session, task.task_id);
      } catch {
        failed++;
      }
    }
    if (failed && props.session === session) {
      tasks.value = before;
      revision.value++;
      toast(tr(`${failed} 条任务未能清理`, `Could not clear ${failed} task(s)`), { tone: 'error' });
    }
  } finally {
    clearingFinished.value = false;
  }
}

async function sendStdin(close = false) {
  const task = current.value;
  if (!task || task.process.status !== 'running' || sendingInput.value) return;
  const data = close ? '' : `${stdinText.value}\n`;
  const session = props.session;
  sendingInput.value = true;
  actionError.value = '';
  try {
    await writeTaskInput(session, task.task_id, data, close);
    if (props.session !== session) return;
    if (!close) stdinText.value = '';
    revision.value++;
  } catch (cause) {
    if (props.session === session && saved.value.selected === task.task_id)
      actionError.value = describeError(cause).message;
  } finally {
    sendingInput.value = false;
  }
}

function loadEarlierOutput() {
  if (windowStart.value <= 0 || loadingEarlier.value) return;
  loadingEarlier.value = true;
  outputLimit.value = Math.min(outputBytes.value, outputLimit.value + OUTPUT_CHUNK);
  followTail.value = false;
}

function onOutputScroll() {
  const el = outputBox.value;
  if (!el) return;
  followTail.value = el.scrollHeight - el.scrollTop - el.clientHeight < 28;
  if (el.scrollHeight > el.clientHeight && el.scrollTop <= 160 && windowStart.value > 0 && !loadingEarlier.value) {
    loadEarlierOutput();
  }
}

function jumpBottom() {
  followTail.value = true;
  const el = outputBox.value;
  if (el) el.scrollTop = el.scrollHeight;
}

function tryStepBack(): boolean {
  if (childPreview.value) {
    childPreview.value = undefined;
    return true;
  }
  if (visit.back()) return true;
  if (saved.value.tab === 'background' && saved.value.selected) {
    saved.value.selected = '';
    return true;
  }
  if (saved.value.tab === 'background' && launchOpen.value) {
    launchOpen.value = false;
    return true;
  }
  return false;
}
function back() {
  if (!tryStepBack()) emit('close');
}
defineExpose({ goBack: tryStepBack });
useBackLayer(
  () => !props.embedded && props.open && props.mobile,
  () => {
    if (childPreview.value) childPreview.value = undefined;
    else if (!visit.back()) emit('close');
  },
  () => 45,
);
watch(
  () => props.session,
  () => {
    tasks.value = [];
    output.value = '';
    outputBytes.value = 0;
    windowStart.value = 0;
    error.value = '';
    launchOpen.value = false;
    launchError.value = '';
    query.value = '';
    filter.value = 'all';
    loaded.value = false;
  },
);
watch(
  [active, () => props.session, revision],
  (_, __, cleanup) => {
    if (!active.value) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    cleanup(() => {
      controller.abort();
      clearTimeout(timer);
    });
    const session = props.session;
    async function refresh() {
      loading.value = true;
      try {
        const result = await sessionTasks(session, controller.signal);
        if (controller.signal.aborted) return;
        tasks.value = result.tasks.filter((task) => task.background && !removingIds.value.has(task.task_id));
        emit('count', tasks.value.filter((task) => task.process.status === 'running').length);
        error.value = '';
        if (saved.value.selected && !tasks.value.some((task) => task.task_id === saved.value.selected))
          saved.value.selected = '';
      } catch (cause) {
        if (!controller.signal.aborted) error.value = describeError(cause).message;
      } finally {
        if (!controller.signal.aborted) {
          loaded.value = true;
          loading.value = false;
          timer = setTimeout(refresh, 2500);
        }
      }
    }
    void refresh();
  },
  { immediate: true },
);
watch(
  [active, () => props.session, () => saved.value.tab, () => saved.value.selected, revision, outputLimit],
  (_, __, cleanup) => {
    outputError.value = '';
    if (!saved.value.selected) {
      output.value = '';
      outputBytes.value = 0;
      windowStart.value = 0;
      loadingEarlier.value = false;
      return;
    }
    if (!active.value || saved.value.tab !== 'background') {
      loadingEarlier.value = false;
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    cleanup(() => {
      controller.abort();
      clearTimeout(timer);
    });
    const session = props.session;
    const id = saved.value.selected;
    let first = true;
    async function refresh() {
      try {
        const head = await taskOutput(session, id, 0, 0, controller.signal);
        if (controller.signal.aborted) return;
        const limit = outputLimit.value;
        const offset = Math.max(0, head.output_bytes - limit);
        // Output is append-only. A status change need not download the same window again.
        const result =
          !first && head.output_bytes === outputBytes.value && offset === windowStart.value
            ? { ...head, text: output.value }
            : head.output_bytes
              ? await taskOutput(session, id, offset, limit, controller.signal)
              : head;
        if (controller.signal.aborted) return;
        const el = outputBox.value;
        const shouldFollow =
          first && followTail.value
            ? true
            : el
              ? el.scrollHeight - el.scrollTop - el.clientHeight < 28
              : followTail.value;
        const previousHeight = el?.scrollHeight ?? 0;
        const previousTop = el?.scrollTop ?? 0;
        const expandedEarlier = loadingEarlier.value;
        output.value = result.text;
        outputBytes.value = result.output_bytes;
        windowStart.value = offset;
        outputError.value = '';
        loadingEarlier.value = false;
        const listed = tasks.value.find((task) => task.task_id === id);
        if (listed) listed.process = result.process;
        await nextTick();
        if (controller.signal.aborted) return;
        if (expandedEarlier && outputBox.value) {
          outputBox.value.scrollTop = previousTop + Math.max(0, outputBox.value.scrollHeight - previousHeight);
        } else if (shouldFollow && outputBox.value) {
          outputBox.value.scrollTop = outputBox.value.scrollHeight;
        }
        first = false;
        if (result.process.status !== 'running') return;
      } catch (cause) {
        loadingEarlier.value = false;
        if (!controller.signal.aborted) outputError.value = describeError(cause).message;
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 2000);
    }
    void refresh();
  },
  { immediate: true },
);
const usesHostHeaderActions = computed(
  () =>
    !!props.headerActions &&
    saved.value.tab === 'background' &&
    !current.value &&
    !childPreview.value &&
    !(props.mobile && launchOpen.value),
);
</script>

<template>
  <div class="tasks-embedded">
    <Teleport v-if="usesHostHeaderActions && (showHeaderActions ?? open)" :to="headerActions!">
      <button
        type="button"
        class="btn ghost icon-only"
        :title="tr('运行后台命令', 'Run background command')"
        :aria-label="tr('运行后台命令', 'Run background command')"
        :aria-expanded="launchOpen"
        @click="toggleLaunch"
      >
        <Icon name="plus" />
      </button>
      <button
        type="button"
        class="btn ghost icon-only"
        :disabled="loading"
        :title="tr('刷新', 'Refresh')"
        :aria-label="tr('刷新', 'Refresh')"
        @click="revision++"
      >
        <Icon name="refresh-cw" :class="{ spin: loading }" />
      </button>
    </Teleport>
    <div
      v-if="childPreview || (saved.tab === 'background' && !usesHostHeaderActions)"
      class="tasks-embedded-bar"
      data-sheet-drag-ignore
    >
      <button
        v-if="childPreview || (saved.tab === 'background' && (saved.selected || (mobile && launchOpen)))"
        type="button"
        class="btn ghost icon-only"
        :aria-label="tr('返回', 'Back')"
        @click="back"
      >
        <Icon name="arrow-left" />
      </button>
      <span class="tasks-embedded-title">
        {{
          childPreview
            ? sessionTitle(childPreview)
            : current
              ? current.command
              : runningCount
                ? tr(`${runningCount} 个运行中 · 共 ${tasks.length} 项`, `${runningCount} running · ${tasks.length} total`)
                : tasks.length
                  ? tr(`共 ${tasks.length} 项`, `${tasks.length} tasks`)
                  : tr('暂无后台任务', 'No background tasks')
        }}
      </span>
      <div v-if="saved.tab === 'background'" class="tasks-embedded-actions">
        <button
          v-if="!current"
          type="button"
          class="btn ghost icon-only"
          :title="tr('运行后台命令', 'Run background command')"
          :aria-label="tr('运行后台命令', 'Run background command')"
          :aria-expanded="launchOpen"
          @click="toggleLaunch"
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          class="btn ghost icon-only"
          :disabled="loading"
          :title="tr('刷新', 'Refresh')"
          :aria-label="tr('刷新', 'Refresh')"
          @click="revision++"
        >
          <Icon name="refresh-cw" :class="{ spin: loading }" />
        </button>
      </div>
    </div>
    <SessionSubagents
      v-if="showingChildren"
      v-show="!childPreview"
      @preview="childPreview = $event"
      :session="session"
      @opening="emit('openingChild', $event)"
    />
    <ReadOnlyTranscript v-if="showingChildren && childPreview" :key="childPreview.id" :session="childPreview.id" />
    <SessionTerminal
      v-if="terminalMounted"
      v-show="saved.tab === 'terminal'"
      :key="JSON.stringify([session, prefs.terminalEngine.value])"
      :session="session"
      :active="open && (props.active ?? open) && saved.tab === 'terminal'"
      :mobile="mobile"
    />
    <div v-show="saved.tab === 'background'" class="task-sidebar">
      <p v-if="error" class="task-banner err" role="alert">{{ error }}</p>

      <template v-if="current">
        <div class="task-detail">
          <section class="task-detail-card">
            <div class="task-detail-top">
              <div class="task-detail-status">
                <span class="task-mark" :data-tone="taskTone(current)">
                  <Icon :name="taskIcon(current)" :size="14" :class="{ spin: current.process.status === 'running' }" />
                </span>
                <div class="task-detail-summary">
                  <div class="task-detail-badges">
                    <strong class="task-state-text" :data-tone="taskTone(current)">{{ label(current) }}</strong>
                    <span v-if="exitChip(current)" class="task-chip" :data-tone="taskTone(current)">{{
                      exitChip(current)
                    }}</span>
                    <span v-if="current.process.status === 'running'" class="task-elapsed">{{
                      formatElapsed(current.started_at)
                    }}</span>
                  </div>
                  <small class="task-time">{{ fmtDateTime(current.started_at) }}</small>
                </div>
              </div>
              <div class="task-controls" :aria-busy="terminating">
                <template v-if="current.process.status === 'running'">
                  <button class="btn sm" :disabled="terminating" @click="terminate('graceful')">
                    <Icon name="square" :size="12" />{{
                      terminating ? tr('正在结束…', 'Stopping…') : tr('终止', 'Stop')
                    }}
                  </button>
                  <button class="btn sm danger" :disabled="terminating" @click="terminate('force')">
                    {{ tr('强杀', 'Kill') }}
                  </button>
                </template>
                <template v-else>
                  <button
                    class="btn sm ghost"
                    :disabled="launching"
                    :title="tr('重新运行此命令', 'Run this command again')"
                    @click="launch(current.command)"
                  >
                    <Icon name="play" :size="12" />{{ tr('重跑', 'Rerun') }}
                  </button>
                  <Hint :text="tr('删除记录', 'Delete record')"
                    ><button
                      class="btn sm ghost danger icon-only"
                      :disabled="removingIds.has(current.task_id)"
                      :aria-label="tr('删除记录', 'Delete record')"
                      @click="deleteTask(current)"
                    >
                      <Icon name="trash-2" :size="14" /></button
                  ></Hint>
                </template>
              </div>
            </div>
            <div class="task-command-box">
              <code>{{ current.command }}</code>
              <CopyButton :key="current.task_id" :text="current.command" :label="tr('复制命令', 'Copy command')" />
            </div>
            <p v-if="actionError" class="task-inline-error" role="alert">{{ actionError }}</p>
            <p v-if="current.process.error" class="task-inline-error" role="alert">{{ current.process.error }}</p>
          </section>

          <section class="task-output-frame">
            <header class="task-output-bar">
              <div class="task-output-meta">
                <span>{{ tr('输出', 'Output') }}</span>
                <small v-if="outputBytes">{{ fmtBytes(outputBytes) }}</small>
              </div>
              <div class="task-output-actions">
                <Hint v-if="!followTail && output" :text="tr('回到底部', 'Jump to bottom')"
                  ><button
                    type="button"
                    class="btn ghost icon-only task-bar-icon"
                    :aria-label="tr('回到底部', 'Jump to bottom')"
                    @click="jumpBottom"
                  >
                    <Icon name="arrow-down" :size="14" /></button
                ></Hint>
                <Hint :text="wrapOutput ? tr('取消自动换行', 'Disable line wrap') : tr('开启自动换行', 'Wrap lines')"
                  ><button
                    type="button"
                    class="btn ghost icon-only task-bar-icon"
                    :aria-pressed="wrapOutput"
                    :aria-label="tr('自动换行', 'Toggle line wrap')"
                    @click="wrapOutput = !wrapOutput"
                  >
                    <Icon name="wrap-text" :size="14" /></button
                ></Hint>
                <CopyButton v-if="output" :text="output" :label="tr('复制输出', 'Copy output')" />
              </div>
            </header>
            <p v-if="outputError" class="task-banner err" role="alert">{{ outputError }}</p>
            <pre
              ref="outputBox"
              class="task-output"
              :class="{ nowrap: !wrapOutput }"
              tabindex="0"
              :aria-label="tr('任务输出', 'Task output')"
              @scroll="onOutputScroll"
              >{{ output || tr('暂无输出', 'No output yet') }}</pre>
            <form v-if="current.process.status === 'running'" class="task-stdin" @submit.prevent="sendStdin(false)">
              <input
                v-model="stdinText"
                class="input"
                data-focus-input
                :disabled="sendingInput"
                :placeholder="tr('发送标准输入…', 'Send stdin…')"
                :aria-label="tr('发送标准输入', 'Send stdin')"
              />
              <button type="submit" class="btn sm" :disabled="sendingInput">
                <Icon name="send" :size="13" />
              </button>
              <Hint :text="tr('关闭标准输入 (EOF)', 'Close stdin (EOF)')"
                ><button type="button" class="btn sm ghost" :disabled="sendingInput" @click="sendStdin(true)">
                  EOF
                </button></Hint
              >
            </form>
          </section>
        </div>
      </template>

      <template v-else>
        <form v-if="launchOpen" class="task-launch" @submit.prevent="launch()">
          <div class="task-launch-row">
            <input
              ref="launchInput"
              v-model="launchCommand"
              class="input"
              data-focus-input
              :disabled="launching"
              :placeholder="tr('输入要在后台运行的命令…', 'Enter a command to run in background…')"
              :aria-label="tr('后台命令', 'Background command')"
              @keydown.esc.stop="launchOpen = false"
            />
            <button type="submit" class="btn primary sm" :disabled="launching || !launchCommand.trim()">
              {{ launching ? tr('启动中…', 'Starting…') : tr('运行', 'Run') }}
            </button>
          </div>
          <p v-if="launchError" class="task-inline-error" role="alert">{{ launchError }}</p>
        </form>

        <div v-if="tasks.length" class="task-toolbar">
          <SelectField
            v-model="filter"
            segmented="always"
            :aria-label="tr('任务状态筛选', 'Filter tasks by status')"
            :options="[
              { value: 'all', label: tr(`全部 ${tasks.length}`, `All ${tasks.length}`) },
              { value: 'running', label: tr(`运行中 ${runningCount}`, `Running ${runningCount}`) },
              { value: 'finished', label: tr(`已结束 ${finishedTasks.length}`, `Done ${finishedTasks.length}`) },
            ]"
          />
          <label v-if="tasks.length >= 6" class="task-search">
            <Icon name="search" :size="14" />
            <input
              v-model="query"
              type="search"
              :placeholder="tr('筛选命令…', 'Filter commands…')"
              :aria-label="tr('筛选命令', 'Filter commands')"
            />
          </label>
          <Hint v-if="finishedTasks.length" :text="tr('清理已结束任务', 'Clear finished tasks')"
            ><button
              type="button"
              class="btn ghost icon-only task-clear-btn"
              :disabled="clearingFinished"
              :aria-label="tr('清理已结束任务', 'Clear finished tasks')"
              @click="clearFinished"
            >
              <Icon name="eraser" :size="15" /></button
          ></Hint>
        </div>

        <div v-if="!tasks.length && !error" class="task-empty">
          <span class="task-empty-icon"
            ><Icon
              :name="!loaded && loading ? 'loader-circle' : 'steps'"
              :size="20"
              :class="{ spin: !loaded && loading }"
          /></span>
          <p>
            {{
              !loaded && loading
                ? tr('正在读取任务…', 'Loading tasks…')
                : tr('此会话暂无后台任务', 'No background tasks in this session')
            }}
          </p>
          <button v-if="loaded && !launchOpen" type="button" class="btn sm ghost" @click="toggleLaunch">
            <Icon name="plus" :size="14" />{{ tr('运行后台命令', 'Run background command') }}
          </button>
        </div>

        <div v-else-if="!filteredTasks.length" class="task-empty">
          <p>{{ tr('没有匹配的后台任务', 'No matching background tasks') }}</p>
        </div>

        <div v-else class="task-list-frame">
          <div class="task-list-scroll" role="list">
            <template
              v-for="(group, groupIndex) in showGroups
                ? [
                    { key: 'running', title: tr('运行中', 'Running'), items: visibleRunning },
                    { key: 'finished', title: tr('已结束', 'Finished'), items: visibleFinished },
                  ]
                : [{ key: 'all', title: '', items: filteredTasks }]"
              :key="group.key"
            >
              <div v-if="group.title" class="task-group-head" :class="{ spaced: groupIndex > 0 }">
                <span>{{ group.title }}</span>
                <small>{{ group.items.length }}</small>
              </div>
              <div
                v-for="task in group.items"
                :key="task.task_id"
                class="task-row"
                :data-tone="taskTone(task)"
                role="listitem"
              >
                <button class="task-open" @click="openTask(task.task_id)">
                  <span class="task-mark" :data-tone="taskTone(task)">
                    <Icon :name="taskIcon(task)" :size="14" :class="{ spin: task.process.status === 'running' }" />
                  </span>
                  <span class="task-row-main">
                    <code class="task-cmd">{{ commandSummary(task.command) }}</code>
                    <span class="task-meta">
                      <span class="task-state-text" :data-tone="taskTone(task)">{{ label(task) }}</span>
                      <span v-if="exitChip(task)" class="task-chip" :data-tone="taskTone(task)">{{
                        exitChip(task)
                      }}</span>
                      <span v-if="task.process.status === 'running'" class="task-elapsed">{{
                        formatElapsed(task.started_at)
                      }}</span>
                      <span class="task-time" :title="fmtDateTime(task.started_at)">{{
                        relTime(task.started_at, i18n.t)
                      }}</span>
                    </span>
                  </span>
                </button>
                <div class="task-row-actions">
                  <CopyButton class="task-row-btn" :text="task.command" :label="tr('复制命令', 'Copy command')" />
                  <Icon name="chevron-right" :size="14" class="task-chevron" aria-hidden="true" />
                </div>
              </div>
            </template>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.tasks-embedded {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.tasks-embedded-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 10px 4px 14px;
  border-bottom: 1px solid var(--line);
}
.tasks-embedded-bar :deep(.btn.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.tasks-embedded-bar :deep(.btn.icon-only .icon) {
  width: 16px;
  height: 16px;
}
.tasks-embedded-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
@media (max-width: 899px) {
  .tasks-embedded-bar {
    min-height: 44px;
    padding: 4px 8px 4px 14px;
  }
  .tasks-embedded-bar :deep(.btn.icon-only) {
    width: 34px;
    height: 34px;
    min-height: 34px;
    border-radius: 9px;
  }
  .tasks-embedded-bar :deep(.btn.icon-only .icon) {
    width: 17px;
    height: 17px;
  }
}
.tasks-embedded-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--fg-muted);
}
.task-actions-full {
  display: flex;
}
.task-actions-compact {
  display: none;
}
@container (max-width:335px) {
  .task-actions-full {
    display: none;
  }
  .task-actions-compact {
    display: flex;
  }
  .tasks-sidebar-host :deep(.island-title) {
    min-width: 58px;
  }
  .task-actions-compact :deep(button) {
    width: 30px;
    min-width: 30px;
  }
}

.task-sidebar {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: 6px 12px 12px;
  gap: 8px;
  overflow: hidden;
}
.task-banner {
  margin: 0;
  padding: 8px 12px;
  border-radius: 10px;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.task-banner.err {
  color: var(--err);
  background: color-mix(in srgb, var(--err) 10%, transparent);
}
.task-launch {
  display: grid;
  gap: 6px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg-raised);
  flex: none;
}
.task-launch-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.task-launch-row .input {
  flex: 1;
  min-width: 0;
  font: 12px/1.4 var(--mono);
  min-height: 32px;
  padding: 5px 9px;
}
.task-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  flex: none;
}
.task-toolbar :deep(.choice-capsule) {
  flex: none;
  max-width: 100%;
  padding: 2px;
  border-radius: 10px;
  overflow-x: auto;
  scrollbar-width: none;
}
.task-toolbar :deep(.choice-capsule > button) {
  height: 28px;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 12px;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.task-clear-btn {
  width: 32px;
  height: 32px;
  min-height: 32px;
  margin-left: auto;
  border-radius: 9px;
  color: var(--fg-subtle);
  flex: none;
}
.task-search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 120px;
  min-width: 110px;
  height: 32px;
  min-height: 32px;
  padding: 0 9px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-raised);
  color: var(--fg-subtle);
  box-sizing: border-box;
  transition: border-color var(--dur-fast);
}
.task-search:focus-within {
  border-color: var(--accent);
}
.task-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--fg);
  font-size: 12.5px;
  outline: none;
}
.task-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px 16px;
  color: var(--fg-subtle);
  text-align: center;
}
.task-empty-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: var(--bg-raised);
  border: 1px solid var(--line);
}
.task-empty p {
  margin: 0;
  font-size: 13px;
  color: var(--fg-muted);
}
.task-list-frame {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: clip;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--bg-raised);
}
.task-list-scroll {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
}
.task-list-scroll::-webkit-scrollbar-track:vertical {
  margin: 8px 0;
}
.task-list-scroll::-webkit-scrollbar-thumb {
  border-color: transparent;
  background-clip: padding-box;
}
@media (max-width: 899px) {
  .task-list-frame {
    background: var(--bg-group);
    border: 0;
    border-radius: 16px;
  }
}
.task-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--fg-subtle);
  background: var(--bg-sunken);
  border-bottom: 1px solid var(--line);
  font-variant-numeric: tabular-nums;
}
.task-group-head.spaced {
  border-top: 1px solid var(--line);
}
.task-row {
  display: flex;
  align-items: center;
  min-width: 0;
  border-bottom: 1px solid var(--line);
}
.task-row:last-child {
  border-bottom: 0;
}
@media (hover: hover) {
  .task-row:hover {
    background: var(--bg-hover);
  }
}
.task-open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 4px 11px 12px;
  border: 0;
  background: transparent;
  color: var(--fg);
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.task-open:focus-visible {
  outline: none;
}
.task-row:has(.task-open:focus-visible) {
  background: var(--bg-hover);
}
@media (forced-colors: active) {
  .task-open:focus-visible .task-cmd {
    text-decoration: underline;
  }
}
.task-mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  margin-top: 1px;
  border-radius: 8px;
  background: var(--bg-sunken);
  color: var(--fg-subtle);
}
.task-mark[data-tone='running'] {
  background: var(--accent-soft);
  color: var(--accent);
}
.task-mark[data-tone='ok'] {
  color: var(--ok);
}
.task-mark[data-tone='err'] {
  background: color-mix(in srgb, var(--err) 12%, transparent);
  color: var(--err);
}
.task-mark[data-tone='warn'] {
  background: color-mix(in srgb, var(--warn) 14%, transparent);
  color: var(--warn);
}
.task-row-main {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 5px;
}
.task-cmd {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  font: 12.5px/1.45 var(--mono);
  color: var(--fg);
}
.task-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--fg-subtle);
  font-variant-numeric: tabular-nums;
}
.task-state-text {
  font-weight: 500;
  color: var(--fg-muted);
}
.task-state-text[data-tone='running'] {
  color: var(--accent);
}
.task-state-text[data-tone='err'] {
  color: var(--err);
}
.task-state-text[data-tone='warn'] {
  color: var(--warn);
}
.task-chip {
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--bg-sunken);
  font: 11px/1.35 var(--mono);
  color: var(--fg-muted);
}
.task-chip[data-tone='err'] {
  color: var(--err);
}
.task-elapsed {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--accent);
}
.task-time {
  color: var(--fg-subtle);
  font-size: 11px;
}
.task-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding-right: 8px;
  flex: none;
}
.task-row-btn {
  width: 28px;
  height: 28px;
  min-height: 28px;
  color: var(--fg-subtle);
}
.task-row-btn :deep(.icon),
.task-bar-icon :deep(.icon),
.task-output-actions :deep(.copy-btn .icon) {
  width: 14px;
  height: 14px;
}
.task-chevron {
  color: var(--fg-subtle);
  opacity: 0.6;
  margin-left: 2px;
  pointer-events: none;
}
.task-detail {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 8px;
}
.task-detail-card {
  display: grid;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--bg-raised);
  flex: none;
}
.task-detail-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.task-detail-status {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  min-width: 0;
}
.task-detail-summary {
  display: grid;
  gap: 2px;
  min-width: 0;
}
.task-detail-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 13px;
}
.task-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.task-controls .btn {
  gap: 4px;
}
.task-command-box {
  position: relative;
  border-radius: 10px;
  background: var(--bg-sunken);
  border: 1px solid var(--line);
  overflow: hidden;
}
.task-command-box code {
  display: block;
  width: 100%;
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 92px;
  overflow: auto;
  padding: 8px 42px 8px 10px;
  font: 12px/1.5 var(--mono);
  color: var(--fg);
  user-select: text;
}
.task-command-box :deep(.copy-btn) {
  position: absolute;
  top: 4px;
  right: 10px;
  width: 28px;
  height: 28px;
  min-height: 28px;
  background: color-mix(in srgb, var(--bg-sunken) 88%, transparent);
}
.task-command-box :deep(.copy-btn .icon) {
  width: 14px;
  height: 14px;
}
.task-inline-error {
  margin: 0;
  font-size: 12px;
  color: var(--err);
  overflow-wrap: anywhere;
}
.task-output-frame {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--bg-raised);
  overflow: hidden;
}
.task-output-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg-sunken);
  flex: none;
}
.task-output-meta,
.task-output-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}
.task-output-meta {
  font-size: 12px;
  font-weight: 500;
  color: var(--fg-muted);
}
.task-output-meta small {
  font: 11px var(--mono);
  color: var(--fg-subtle);
}
.task-bar-icon {
  width: 28px;
  height: 28px;
  min-height: 28px;
  color: var(--fg-subtle);
}
.task-bar-icon[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-soft);
}
.task-output {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 12px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: 12px/1.6 var(--mono);
  color: var(--fg);
  user-select: text;
}
.task-output.nowrap {
  white-space: pre;
  overflow-wrap: normal;
}
.task-stdin {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border-top: 1px solid var(--line);
  background: var(--bg-sunken);
  flex: none;
}
.task-stdin .input {
  flex: 1;
  min-width: 0;
  min-height: 32px;
  padding: 5px 9px;
  font: 12px/1.4 var(--mono);
}
@media (max-width: 899px) {
  .task-sidebar {
    padding: 6px 12px max(12px, env(safe-area-inset-bottom));
  }
  .task-list-frame,
  .task-detail-card,
  .task-output-frame,
  .task-launch,
  .task-search {
    background: var(--bg-group);
    border: 0;
    border-radius: 16px;
  }
  .task-row-btn {
    width: 34px;
    height: 34px;
    min-height: 34px;
  }
}
</style>
