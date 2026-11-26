<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import { theme } from '../../core/theme/index.ts';
import { replyContextKey } from '../references/context.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import {
  buildPageReference,
  formatPageState,
  formatPickedElement,
  requestPageState,
  startElementPick,
  updateElementPickTheme,
} from './pageInspect.ts';

const props = defineProps<{
  frame: HTMLIFrameElement;
  session: string;
  blob?: string;
  name: string;
  toolbar?: HTMLElement;
  embedded?: boolean;
}>();

const replies = inject(replyContextKey, undefined);
const active = usePageActivity();
const available = computed(() => active.value && replies?.session.value === props.session);
const busy = ref(false);
const picking = ref(false);
let request: AbortController | undefined;
let stopPick: (() => void) | undefined;

function cancelPick() {
  stopPick?.();
  stopPick = undefined;
  picking.value = false;
}

function cancelAll() {
  request?.abort();
  request = undefined;
  busy.value = false;
  cancelPick();
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    cancelPick();
  }
}

watch(picking, (on, _, cleanup) => {
  if (on) {
    window.addEventListener('keydown', onKey, true);
    cleanup(() => window.removeEventListener('keydown', onKey, true));
  }
});

watch(
  () => theme.resolved.value,
  () => {
    if (picking.value) updateElementPickTheme(props.frame, !!props.embedded);
  },
);

watch([available, () => props.frame, () => props.session, () => props.blob], cancelAll);
onBeforeUnmount(cancelAll);

function explainError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text === 'cross-origin') {
    return tr('当前页面已跳转到跨域地址，无法读取内容', 'Cannot inspect a cross-origin page');
  }
  return text;
}

async function quoteState() {
  if (!replies || busy.value) return;
  cancelPick();
  const controller = new AbortController();
  request = controller;
  busy.value = true;
  try {
    const state = await requestPageState(props.frame, !!props.embedded, controller.signal);
    if (request !== controller) return;
    const { label, text } = formatPageState(state, props.name);
    await replies.add(
      buildPageReference({
        session: props.session,
        blob: props.blob,
        fileName: props.name,
        label,
        text,
      }),
    );
  } catch (error) {
    if (request === controller && !controller.signal.aborted) {
      toast(tr('无法读取页面状态：', 'Could not read page state: ') + explainError(error), { tone: 'error' });
    }
  } finally {
    if (request === controller) {
      request = undefined;
      busy.value = false;
    }
  }
}

function togglePick() {
  if (!replies) return;
  if (picking.value) {
    cancelPick();
    return;
  }
  request?.abort();
  request = undefined;
  busy.value = false;
  picking.value = true;
  stopPick = startElementPick(props.frame, !!props.embedded, {
    async onPicked(result) {
      stopPick = undefined;
      picking.value = false;
      const { label, text } = formatPickedElement(result, props.name);
      await replies.add(
        buildPageReference({
          session: props.session,
          blob: props.blob,
          fileName: props.name,
          label,
          text,
        }),
      );
    },
    onCancel(error) {
      stopPick = undefined;
      picking.value = false;
      if (error) {
        toast(tr('无法选取页面元素：', 'Could not pick element: ') + explainError(error), { tone: 'error' });
      }
    },
  });
}
</script>

<template>
  <Teleport :to="toolbar || 'body'" :disabled="!toolbar">
    <div v-if="available" class="page-inspect-actions" :class="{ floating: !toolbar }">
      <button
        type="button"
        class="btn ghost icon-only page-state-quote"
        :disabled="busy"
        :aria-label="tr('引用页面状态', 'Reference page state')"
        :title="tr('引用页面状态', 'Reference page state')"
        @click="quoteState"
      >
        <Icon :name="busy ? 'loader-circle' : 'quote'" :class="{ spin: busy }" />
      </button>
      <button
        type="button"
        class="btn ghost icon-only page-element-pick"
        :class="{ active: picking }"
        :aria-pressed="picking"
        :aria-label="picking ? tr('取消选取元素', 'Cancel element picker') : tr('选取页面元素', 'Pick page element')"
        :title="picking ? tr('取消选取元素', 'Cancel element picker') : tr('选取页面元素', 'Pick page element')"
        @click="togglePick"
      >
        <Icon :name="picking ? 'x' : 'crosshair'" />
      </button>
    </div>
  </Teleport>
  <span v-if="picking" class="pick-hint popup-palette" role="status">
    {{ tr('点击页面元素以引用（Esc 取消）', 'Click an element to reference (Esc to cancel)') }}
  </span>
</template>

<style scoped>
.page-inspect-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.page-inspect-actions.floating {
  position: absolute;
  z-index: 3;
  right: 8px;
  top: 8px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg-raised);
}
.page-element-pick.active {
  color: var(--accent);
  background: var(--accent-soft);
}
.pick-hint {
  position: absolute;
  z-index: 2;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  padding: 5px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: var(--bg);
  color: var(--fg);
  box-shadow: var(--shadow-menu);
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
}
</style>
