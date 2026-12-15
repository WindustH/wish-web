<script setup lang="ts">
import type { SessionPanel } from './sidebarViews.ts';
import SessionSidebarTitle from './SessionSidebarTitle.vue';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import SessionSettingsPane from './SessionSettingsPane.vue';
import { describeError } from '../../core/i18n/errorMessages.ts';
const errorDetail = (error: unknown) => describeError(error).message;
import SessionPanelModal from '../../domain/chat/SessionPanelModal.vue';
// Session details and usage; requests belong to this mounted session.
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import * as api from '../../core/api/endpoints.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { i18n } from '../../core/i18n/index.ts';
import { intlLocale, tr } from '../../core/i18n/tr.ts';
import { fmtDateTime, fmtTokens } from '../../core/util/fmt.ts';
import type { UsageSnapshot } from '../../core/state/statsSlice.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { providerTitlesRead, useProviderTitles } from '../../domain/providers/useProviderTitles.ts';
import { modelLabel } from '../../domain/providers/modelLabel.ts';
import { presetBrand } from '../../domain/providers/providerPresentation.ts';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import { contextGauge } from './contextUsage.ts';
import { useModelCatalog } from '../../domain/providers/useModelCatalog.ts';
import { useSessionRequests } from './useSessionRequests.ts';

const props = withDefaults(
  defineProps<{
    initialSection?: 'overview' | 'context' | 'settings';
    sidebar?: boolean;
    embedded?: boolean;
    open?: boolean;
    selectionModel?: string;
    selectionEffort?: string;
    selectionBusy?: boolean;
  }>(),
  { initialSection: 'overview', open: true },
);
const emit = defineEmits<{
  close: [];
  navigate: [view: SessionPanel];
  'update:section': [value: 'overview' | 'context' | 'settings'];
}>();
const section = ref(props.initialSection);
const settingsMounted = ref(false);
const contextMounted = ref(false);
watch(
  section,
  (value) => {
    if (value === 'settings') settingsMounted.value = true;
    emit('update:section', value);
  },
  { immediate: true },
);
watch(
  [section, () => props.open],
  ([value, open]) => {
    if (open && value === 'context') contextMounted.value = true;
  },
  { immediate: true },
);
watch(
  () => props.initialSection,
  (value) => {
    section.value = value;
  },
);

const GenerationInspector = defineAsyncComponent(() => import('./GenerationInspector.vue'));
const contextRef = ref<InstanceType<typeof GenerationInspector>>();
defineExpose({ goBack: () => contextRef.value?.goBack() ?? false });
const UsageCharts = defineAsyncComponent(() => import('../usage/UsageCharts.vue'));
const isMobile = useIsMobile();

const snapshot = computed(() => chat.snapshot.value);
const buildId = __BUILD_ID__;
const usage = ref<UsageSnapshot | null>(null);
const err = ref<unknown>(null);
const requests = useSessionRequests();

async function refresh() {
  const id = chat.sessionId.value;
  if (!id) return;
  const current = requests.begin(id);
  err.value = null;
  try {
    const usagePage = await api.sessionUsage(id, { signal: current.signal });
    if (!current()) return;
    usage.value = usagePage;
  } catch (e) {
    if (!current()) return;
    err.value = e; // failures surface with a retry — never a fake empty list
  }
}
const pageActive = usePageActivity();
const documentVisible = useDocumentVisible();
watch(
  () => chat.sessionId.value,
  () => {
    usage.value = null;
  },
);
watch(
  [() => chat.sessionId.value, () => props.open && section.value === 'overview', pageActive, documentVisible],
  ([id, open, active, visible], _, cleanup) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    cleanup(() => {
      stopped = true;
      clearTimeout(timer);
      requests.invalidate();
    });
    if (!id || !open || !active || !visible) return;
    async function poll() {
      await refresh();
      if (!stopped) timer = setTimeout(poll, 5000);
    }
    void poll();
  },
  { immediate: true },
);

const totals = computed(() => usage.value?.statistics.totals);
const tokens = computed(() => totals.value?.tokens);
// Like Statistics, measure the share of input tokens served from cache, not requests.
const cached = computed(() => totals.value?.cache?.read_input_tokens);
const cacheShare = computed(() => {
  const input = tokens.value?.input_tokens;
  if (!input || cached.value == null) return null;
  const ratio = cached.value / input;
  const locale = intlLocale();
  const counts = `${cached.value.toLocaleString(locale)} / ${input.toLocaleString(locale)}`;
  return {
    label: new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(ratio),
    width: `${Math.min(100, ratio * 100)}%`,
    hint: tr(`命中的输入 Token：${counts}`, `Input tokens served from cache: ${counts}`),
  };
});
// The model window comes from its configuration or, failing that, the upstream catalog.
const catalog = useModelCatalog();
const providerTitle = useProviderTitles();
const group = computed(() => catalog.groups.value.find((item) => item.provider.id === snapshot.value?.provider));
const model = computed(() => group.value?.models.find((item) => item.id === snapshot.value?.model));
const brand = computed(() => group.value && presetBrand(group.value.provider.preset));
const gauge = computed(() =>
  contextGauge(
    snapshot.value?.context_tokens,
    snapshot.value?.config?.compaction?.trigger_tokens,
    model.value?.context_window_tokens ?? model.value?.context_window,
  ),
);
const at = (value: number | null) => (value == null ? '0%' : `${Math.min(100, (value / gauge.value.scale) * 100)}%`);
const percent = (value: number) => `${Math.round(value * 100)}%`;
const levelLabel = computed(
  () =>
    ({
      low: tr('空间充足', 'Plenty of room'),
      mid: tr('接近压缩', 'Nearing compaction'),
      high: tr('即将压缩', 'Compaction soon'),
      unknown: tr('等待下一次调用', 'After the next call'),
    })[gauge.value.level],
);
const remaining = computed(() =>
  gauge.value.tokens != null && gauge.value.trigger ? Math.max(0, gauge.value.trigger - gauge.value.tokens) : null,
);
const phase = computed(() => snapshot.value?.phase || 'idle');
</script>

<template>
  <SessionPanelModal
    retain-content
    :open="open"
    :sidebar="sidebar"
    :embedded="embedded"
    :back-layer="sidebar || !isMobile"
    :content-class="`${section === 'context' ? 'context-tab-window ' : ''}session-window usage-info-window`"
    :title="i18n.t('info.title')"
    :page="isMobile"
    @close="$emit('close')"
  >
    <template v-if="sidebar && !embedded" #title
      ><SessionSidebarTitle :current="section" @select="emit('navigate', $event)"
    /></template>
    <SessionSettingsPane
      v-if="settingsMounted"
      embedded
      :open="open && section === 'settings'"
      :selection-model="selectionModel"
      :selection-effort="selectionEffort"
      :selection-busy="selectionBusy"
    />
    <GenerationInspector
      ref="contextRef"
      v-if="contextMounted && chat.sessionId.value"
      :active="open && section === 'context' && pageActive && documentVisible"
      :session-id="chat.sessionId.value"
      :working-directory="snapshot?.descriptor?.cwd"
    />
    <template v-if="section === 'overview'">
      <div v-if="err" class="load-error" role="alert">
        <span>{{ errorDetail(err) }}</span>
        <button class="btn ghost sm" @click="refresh">{{ i18n.t('common.retry') }}</button>
      </div>
      <template v-if="snapshot">
        <header class="info-hero">
          <span class="info-mark"><ProviderIcon :brand="brand" /></span>
          <div class="info-hero-text">
            <strong>{{ snapshot.name || tr('未命名会话', 'Untitled session') }}</strong>
            <small :class="{ unread: !!snapshot.provider && !providerTitlesRead }"
              >{{ modelLabel(snapshot.model || '') || '—' }} ·
              {{ snapshot.provider ? providerTitle(snapshot.provider) : '—' }}</small
            >
          </div>
          <span class="info-phase" :class="phase"><i aria-hidden="true" />{{ i18n.t(`phase.${phase}`) }}</span>
        </header>

        <section class="info-card context-card" :class="gauge.level" :aria-label="i18n.t('info.contextUsage')">
          <header class="info-card-head">
            <h4>{{ tr('上下文', 'Context') }}</h4>
            <span class="context-state"><i aria-hidden="true" />{{ levelLabel }}</span>
          </header>
          <div
            class="context-bar"
            role="meter"
            :aria-valuenow="gauge.tokens ?? 0"
            aria-valuemin="0"
            :aria-valuemax="gauge.trigger ?? gauge.window ?? 0"
            :aria-valuetext="gauge.ratio == null ? levelLabel : percent(gauge.ratio)"
          >
            <span class="context-fill" :style="{ width: at(gauge.tokens) }" />
            <span v-if="gauge.trigger" class="context-trigger" :style="{ left: at(gauge.trigger) }" />
          </div>
          <dl class="context-figures">
            <div class="current">
              <dt>{{ tr('当前占用', 'In use') }}</dt>
              <dd>{{ gauge.tokens == null ? '—' : fmtTokens(gauge.tokens) }}</dd>
              <small>{{
                gauge.ratio == null
                  ? tr('下一次模型调用后更新', 'Updates after the next call')
                  : tr('触发阈值的 ', '') + percent(gauge.ratio) + tr('', ' of the trigger')
              }}</small>
            </div>
            <div class="trigger">
              <dt><i aria-hidden="true" />{{ tr('触发压缩', 'Compaction at') }}</dt>
              <dd>{{ gauge.trigger ? fmtTokens(gauge.trigger) : tr('未启用', 'Off') }}</dd>
              <small>{{ remaining != null ? tr('还剩 ', '') + fmtTokens(remaining) + tr('', ' left') : '' }}</small>
            </div>
            <div class="window">
              <dt>{{ tr('模型上限', 'Model window') }}</dt>
              <dd>{{ gauge.window ? fmtTokens(gauge.window) : tr('未知', 'Unknown') }}</dd>
              <small>{{ gauge.window ? '' : tr('可在模型设置中填写', 'Set it in model settings') }}</small>
            </div>
          </dl>
        </section>

        <section class="info-card">
          <dl class="info-facts">
            <div>
              <dt>{{ tr('当前上下文代次', 'Context generation') }}</dt>
              <dd>{{ snapshot.active_generation }}</dd>
            </div>
            <div>
              <dt>{{ i18n.t('info.queue') }}</dt>
              <dd>{{ snapshot.queue ?? 0 }}</dd>
            </div>
            <div v-if="snapshot.standby_preparing">
              <dt>{{ i18n.t('info.standby') }}</dt>
              <dd>{{ i18n.t('chat.standbyPreparing') }}</dd>
            </div>
            <div class="build-fact">
              <dt>{{ i18n.t('info.build') }}</dt>
              <dd class="info-build">{{ buildId }}</dd>
            </div>
            <div class="wide">
              <dt>{{ i18n.t('info.createdAt') }}</dt>
              <dd>{{ fmtDateTime(snapshot.created_at) }}</dd>
            </div>
            <div class="wide">
              <dt>{{ i18n.t('info.updatedAt') }}</dt>
              <dd>{{ fmtDateTime(snapshot.updated_at) }}</dd>
            </div>
          </dl>
        </section>

        <section v-if="snapshot.custom_instructions?.trim()" class="info-card info-instructions">
          <h4>{{ i18n.t('info.agentCustom') }}</h4>
          <p>{{ snapshot.custom_instructions }}</p>
        </section>
      </template>

      <section class="info-card">
        <header class="info-card-head">
          <h4>{{ i18n.t('info.usage') }}</h4>
        </header>
        <dl v-if="usage" class="info-usage">
          <div>
            <dt>{{ i18n.t('stats.attempts') }}</dt>
            <dd>{{ usage.statistics.model_attempts }}</dd>
          </div>
          <div>
            <dt>{{ i18n.t('stats.tokensIn') }}</dt>
            <dd>{{ fmtTokens(tokens?.input_tokens) }}</dd>
          </div>
          <div>
            <dt>{{ i18n.t('stats.tokensOut') }}</dt>
            <dd>{{ fmtTokens(tokens?.output_tokens) }}</dd>
          </div>
          <div>
            <dt>{{ i18n.t('stats.tokensTotal') }}</dt>
            <dd>{{ fmtTokens(tokens?.total_tokens) }}</dd>
          </div>
        </dl>
        <p v-else-if="!err" class="hint">{{ i18n.t('sessions.loading') }}</p>
        <div v-if="usage" class="info-cache" :data-hint="cacheShare?.hint">
          <span>{{ tr('缓存命中', 'Cache hits') }}</span>
          <span class="cache-tokens"
            >{{ fmtTokens(cached)
            }}<span v-if="cacheShare" class="cache-input"> / {{ fmtTokens(tokens?.input_tokens) }}</span></span
          >
          <span v-if="cacheShare" aria-hidden="true" class="cache-meter"
            ><i :style="{ width: cacheShare.width }"
          /></span>
          <strong
            ><span class="visually-hidden">{{ tr('缓存命中率', 'Cache hit rate') }}</span
            >{{ cacheShare?.label ?? '—' }}</strong
          >
        </div>
      </section>
      <UsageCharts v-if="chat.sessionId.value" :session-id="chat.sessionId.value" />
    </template>
  </SessionPanelModal>
</template>

<style scoped>
.info-hero-text small,
.info-card {
  overflow-wrap: anywhere;
}
.info-card {
  container-type: inline-size;
  padding: 12px;
  margin-bottom: 10px;
}
.info-card-head {
  margin-bottom: 8px;
}
.info-facts {
  gap: 8px 12px;
}
.info-facts > .wide {
  grid-column: 1 / -1;
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.info-facts > .wide dt {
  flex: none;
  margin: 0;
}
.info-facts > .wide dd {
  margin-left: auto;
  font-size: 12px;
  text-align: right;
}

.info-phase {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  padding: 3px 10px 3px 8px;
  border-radius: 99px;
  background: var(--bg-sunken);
  color: var(--fg-muted);
  font-size: 12px;
  font-weight: 500;
}
.info-phase i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--fg-faint);
}
.info-phase.running i {
  background: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
  animation: info-pulse 1.6s ease-in-out infinite;
}
.info-phase.compacting i {
  background: var(--warn);
}
.info-phase.queued i {
  background: var(--fg-subtle);
}
@keyframes info-pulse {
  50% {
    box-shadow: 0 0 0 5px transparent;
  }
}

/* The gauge: the bar spans the model window, the tick marks the compaction trigger. */
.context-card {
  --level: var(--fg-subtle);
  --level-soft: var(--bg-sunken);
}
.context-card.low {
  --level: var(--ok);
  --level-soft: color-mix(in srgb, var(--ok) 14%, transparent);
}
.context-card.mid {
  --level: var(--warn);
  --level-soft: color-mix(in srgb, var(--warn) 16%, transparent);
}
.context-card.high {
  --level: var(--err);
  --level-soft: color-mix(in srgb, var(--err) 16%, transparent);
}
.context-state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px 2px 7px;
  border-radius: 99px;
  background: var(--level-soft);
  color: var(--level);
  font-size: 12px;
  font-weight: 500;
}
.context-state i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.context-bar {
  position: relative;
  height: 6px;
  margin: 14px 0 12px;
  border-radius: 99px;
  background: var(--bg-sunken);
}
.context-fill {
  position: absolute;
  inset: 0 auto 0 0;
  min-width: 0;
  border-radius: 99px;
  background: var(--level);
  transition: width var(--dur) var(--ease-out);
}
.context-trigger {
  position: absolute;
  top: -5px;
  bottom: -5px;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--fg-muted);
}
.context-trigger::after {
  content: '';
  position: absolute;
  top: -4px;
  left: 50%;
  width: 6px;
  height: 6px;
  margin-left: -3px;
  border-radius: 50%;
  background: var(--fg-muted);
}
.context-figures {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.context-figures > div + div {
  padding-left: 12px;
  border-left: 1px solid var(--line);
}
.context-figures dt {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--fg-subtle);
}
.context-figures dt i {
  width: 2px;
  height: 11px;
  border-radius: 1px;
  background: var(--fg-muted);
}
.context-figures dd {
  margin-top: 4px;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
}
.context-figures .current dd {
  color: var(--level);
}
.context-figures small {
  display: block;
  margin-top: 2px;
  font-size: 10px;
  line-height: 1.35;
  color: var(--fg-subtle);
}

.info-build {
  font-family: var(--mono);
  font-size: calc(12px * var(--mono-scale));
  color: var(--fg-muted) !important;
}
.info-instructions h4 {
  margin-bottom: 8px;
}
.info-instructions p {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--fg-muted);
  white-space: pre-wrap;
}
.info-usage {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
.info-usage dt {
  font-size: 11px;
  color: var(--fg-subtle);
}
.info-usage dd {
  margin-top: 4px;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
}
.info-usage div + div {
  padding-left: 8px;
  border-left: 1px solid var(--line);
}
.info-cache {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-top: 10px;
  padding-top: 9px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  color: var(--fg-subtle);
  font-variant-numeric: tabular-nums;
}
.cache-tokens,
.info-cache strong {
  color: var(--fg);
  white-space: nowrap;
}
.info-cache strong {
  margin-inline-start: auto;
  font-size: 13px;
  font-weight: 600;
}
.cache-input {
  color: var(--fg-subtle);
}
.cache-meter {
  flex: 1;
  height: 4px;
  border-radius: 4px;
  background: var(--bg-sunken);
  overflow: hidden;
}
.cache-meter i {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--chart-1);
}
@container (max-width: 20rem) {
  .cache-input {
    display: none;
  }
}
@container (max-width: 15rem) {
  .cache-meter {
    display: none;
  }
}
/* A docked panel can be much narrower than the viewport. */
@container (max-width: 21rem) {
  .info-facts,
  .info-usage {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .info-facts > div {
    grid-column: auto;
  }
  .info-facts > .build-fact {
    grid-column: 1 / -1;
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .info-usage div:nth-child(3) {
    padding-left: 0;
    border-left: 0;
  }
  .context-figures {
    gap: 8px;
  }
  .context-figures > div + div {
    padding-left: 8px;
  }
}
@container (max-width: 16rem) {
  .context-figures {
    grid-template-columns: minmax(0, 1fr);
  }
  .context-figures > div {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 8px;
    align-items: baseline;
  }
  .context-figures > div + div {
    padding-left: 0;
    border-left: 0;
  }
  .context-figures dd {
    margin-top: 0;
  }
  .context-figures small {
    grid-column: 1 / -1;
  }
  .context-figures small:empty {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .info-phase.running i {
    animation: none;
  }
  .context-fill {
    transition: none;
  }
}
</style>

<style>
.context-tab-window.session-sidebar-content,
.context-tab-window > .modal-body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.context-tab-window.modal-card {
  height: min(75dvh, 640px);
}
</style>
