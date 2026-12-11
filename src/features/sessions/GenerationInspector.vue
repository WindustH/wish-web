<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { useVirtualizer } from '@tanstack/vue-virtual';
import * as api from '../../core/api/endpoints.ts';
import { intlLocale, tr } from '../../core/i18n/tr.ts';
import { fmtBytes, fmtDateTime } from '../../core/util/fmt.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import Icon from '../../ui/components/Icon.vue';
import Modal from '../../ui/components/Modal.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import Markdown from '../../ui/components/Markdown.vue';
import { highlightCode } from '../../ui/codeHighlight.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import SelectField from '../../domain/providers/SelectField.vue';
import CopyButton from '../../ui/components/CopyButton.vue';
import {
  formatSummaryPreview,
  formatSummaryTool,
  generationMessageBytes,
  generationMessagePreview,
  generationText,
  generationToolResult,
  generationToolSummary,
  type ToolRowSummary,
} from './generationText.ts';
import { toolIcon } from './entries/processDetails.ts';
import { measureChatElement, observeChatRect, refreshChatViewport } from '../../domain/chat/virtualMeasurements.ts';

const props = withDefaults(defineProps<{ sessionId: string; workingDirectory?: string; active?: boolean }>(), {
  active: true,
});
const isMobile = useIsMobile();
const generations = shallowRef<api.StoredGeneration[]>([]);
const page = shallowRef<api.GenerationStructure>();
const selected = ref<number>();
const kind = ref('');
const origin = ref('');
const reversed = ref(false);
const quick = ref('all');
const busy = ref(false);
const error = ref('');
const scroll = ref<HTMLElement>();
const desktopToolbar = ref<HTMLElement>();
const toolbar = ref<HTMLElement>();
const scrollMargin = ref(0);

const isFullEntry = (entry: api.GenerationStructureItem): entry is api.GenerationEntry => 'message' in entry;
const entryRole = (entry: api.GenerationStructureItem) =>
  isFullEntry(entry) ? (Object.keys(entry.message)[0] ?? '') : entry.role;
const entryFixed = (entry: api.GenerationStructureItem, role: string) =>
  isFullEntry(entry) ? !!entry.message[role]?.fixed : !!entry.fixed;
const entryCallId = (entry: api.GenerationStructureItem): string | null => {
  if (isFullEntry(entry)) return entry.message.ToolUse?.call_id ?? entry.message.ToolResult?.call_id ?? null;
  return entry.tool?.call_id ?? null;
};

watch(
  [toolbar, isMobile],
  ([element, mobile], _, onCleanup) => {
    if (!element || !mobile) {
      scrollMargin.value = 0;
      return;
    }
    const measureToolbar = () => (scrollMargin.value = element.offsetHeight);
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measureToolbar);
    });
    measureToolbar();
    observer.observe(element);
    onCleanup(() => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    });
  },
  { flush: 'post' },
);

interface DetailState {
  title: string;
  text: string;
  json: string;
  loading?: boolean;
  error?: string;
  entryId?: number;
  generationId?: number;
  tools?: boolean;
  position?: number;
  tool?: string;
  callId?: string;
  recordedAt?: number;
  bytes?: number;
  markdown?: boolean;
  result?: NonNullable<ReturnType<typeof generationToolResult>>;
}
const detail = ref<DetailState | null>(null);
const resultView = ref('text');
const emptyModelResult = computed(() => tr('模型可见结果为空', 'The model-visible result is empty'));
const detailText = computed(() => {
  const value = detail.value;
  if (!value || value.loading || value.error) return '';
  if (resultView.value === 'json') return value.json;
  if (value.result) return resultView.value === 'model' ? value.result.model : value.result.execution;
  return value.text;
});
const highlighted = computed(() =>
  resultView.value === 'json' || resultView.value === 'execution' ? highlightCode(detailText.value, 'json') : '',
);
const detailIndex = computed(() => cards.value.findIndex((card) => card.position === detail.value?.position));
const canGoNext = computed(
  () =>
    detailIndex.value >= 0 &&
    (detailIndex.value < cards.value.length - 1 || (kind.value !== 'Tools' && page.value?.next != null)),
);
const roles = computed<Record<string, { label: string; icon: string }>>(() => ({
  Tools: { label: tr('工具定义', 'Tool definitions'), icon: 'extensions' },
  System: { label: tr('系统', 'System'), icon: 'settings' },
  Developer: { label: tr('开发者', 'Developer'), icon: 'instruction' },
  User: { label: tr('用户', 'User'), icon: 'account' },
  Assistant: { label: tr('助手', 'Assistant'), icon: 'bot' },
  Reasoning: { label: tr('思考', 'Reasoning'), icon: 'thinking' },
  ToolUse: { label: tr('工具调用', 'Tool call'), icon: 'tool' },
  ToolResult: { label: tr('工具结果', 'Tool result'), icon: 'terminal' },
  UpstreamCompaction: { label: tr('上游压缩', 'Upstream compaction'), icon: 'archive' },
}));

let controller = new AbortController();
let detailController = new AbortController();
let version = 0;
let detailVersion = 0;
let retry: () => void = () => {
  void refresh();
};

const entryCache = new Map<number, api.GenerationEntry>();
const generationCache = new Map<number, api.StoredGeneration>();
function cacheEntry(entry: api.GenerationEntry) {
  entryCache.delete(entry.id);
  entryCache.set(entry.id, entry);
  if (entryCache.size > 64) {
    const oldest = entryCache.keys().next().value;
    if (oldest !== undefined) entryCache.delete(oldest);
  }
}
function cacheGeneration(generation: api.StoredGeneration | undefined) {
  if (!generation?.config) return;
  generationCache.delete(generation.id);
  generationCache.set(generation.id, generation);
  if (generationCache.size > 16) {
    const oldest = generationCache.keys().next().value;
    if (oldest !== undefined) generationCache.delete(oldest);
  }
}

const status = (value: string) =>
  ({ Active: tr('当前', 'Current'), Standby: tr('备用', 'Standby'), Sealed: tr('历史', 'Historical') })[value] ?? value;
const generationStatusMap = computed(
  () => new Map(generations.value.map((generation) => [String(generation.id), generation.status])),
);
const generationOptions = computed(() =>
  generations.value.map((generation) => ({
    value: String(generation.id),
    label: `#${generation.id} · ${status(generation.status)}`,
    annotation:
      page.value?.generation.id === generation.id
        ? tr(`${page.value.count} 条`, `${page.value.count}`)
        : undefined,
  })),
);
const kindOptions = computed(() => [
  { value: 'all', label: tr('全部类型', 'All types') },
  ...Object.entries(roles.value).map(([value, { label }]) => ({ value, label })),
]);
const originOptions = computed(() => [
  { value: 'all', label: tr('全部来源', 'All origins') },
  { value: 'Imported', label: tr('导入', 'Imported') },
  { value: 'Input', label: tr('用户输入', 'User input') },
  { value: 'Model', label: tr('模型生成', 'Model output') },
  { value: 'Tool', label: tr('工具执行', 'Tool execution') },
  { value: 'Interrupted', label: tr('中止时保留', 'Kept after interruption') },
  { value: 'Context', label: tr('上下文', 'Context') },
  { value: 'Summary', label: tr('摘要', 'Summary') },
]);
const quickOptions = computed(() => [
  { value: 'all', label: tr('全部', 'All') },
  { value: 'dialogue', label: tr('对话', 'Dialogue') },
  { value: 'tools', label: tr('工具', 'Tools') },
]);
const hasMenuFilter = computed(() => Boolean(kind.value || origin.value || (isMobile.value && quick.value !== 'all')));
const filterMenuItems = computed<MenuItem[]>(() => {
  const items: MenuItem[] = [];
  if (isMobile.value) {
    for (const opt of quickOptions.value) {
      items.push({
        key: `quick:${opt.value}`,
        label: opt.label,
        icon: opt.value === 'all' ? 'filter' : opt.value === 'dialogue' ? 'chat' : 'tool',
        checked: !kind.value && quick.value === opt.value,
      });
    }
  }
  const activeKindLabel = kind.value ? roles.value[kind.value]?.label : '';
  const activeOriginLabel = origin.value ? originOptions.value.find((o) => o.value === origin.value)?.label : '';
  items.push({
    key: 'kind-group',
    label: activeKindLabel ? `${tr('消息类型', 'Message type')} · ${activeKindLabel}` : tr('消息类型', 'Message type'),
    icon: 'chat',
    separator: isMobile.value,
    children: kindOptions.value.map((opt) => ({
      key: `kind:${opt.value}`,
      label: opt.label,
      icon: opt.value === 'all' ? 'filter' : roles.value[opt.value]?.icon,
      checked: (kind.value || 'all') === opt.value,
    })),
  });
  items.push({
    key: 'origin-group',
    label: activeOriginLabel ? `${tr('来源', 'Origin')} · ${activeOriginLabel}` : tr('来源', 'Origin'),
    icon: 'tag',
    children: originOptions.value.map((opt) => ({
      key: `origin:${opt.value}`,
      label: opt.label,
      checked: (origin.value || 'all') === opt.value,
    })),
  });
  if (hasMenuFilter.value) {
    items.push({
      key: 'reset',
      label: tr('清除筛选', 'Reset filters'),
      icon: 'x',
      separator: true,
    });
  }
  return items;
});

const generationToolCount = (generation: api.StoredGeneration) => {
  if (typeof generation.tool_count === 'number') return generation.tool_count;
  return Array.isArray(generation.config?.tools) ? generation.config.tools.length : 0;
};

interface CardItem {
  entry: api.GenerationStructureItem;
  position: number;
  role: string;
  tools: boolean;
  toolCount?: number;
}

const cards = computed<CardItem[]>(() => {
  if (!page.value) return [];
  const entries: CardItem[] =
    kind.value === 'Tools'
      ? []
      : page.value.items.flatMap((entry, index) => {
          const role = entryRole(entry);
          if (quick.value === 'dialogue' && role !== 'User' && role !== 'Assistant') return [];
          if (quick.value === 'tools' && role !== 'ToolUse' && role !== 'ToolResult') return [];
          return [{ entry, position: page.value!.positions[index]!, role, tools: false }];
        });
  if (quick.value !== 'dialogue' && (!kind.value || kind.value === 'Tools') && !origin.value) {
    const toolsList = page.value.generation.config?.tools;
    const count = generationToolCount(page.value.generation);
    const definitions: CardItem = {
      entry: Array.isArray(toolsList)
        ? {
            id: -1,
            origin: 'Generation',
            recorded_at: 0,
            model_call_id: null,
            message: { Tools: toolsList },
          }
        : {
            id: -1,
            origin: 'Generation',
            recorded_at: 0,
            model_call_id: null,
            role: 'Tools',
            bytes: 0,
            preview: '',
          },
      position: -1,
      role: 'Tools',
      tools: true,
      toolCount: count,
    };
    if (!reversed.value) entries.unshift(definitions);
    else if (page.value.next == null || kind.value === 'Tools') entries.push(definitions);
  }
  return entries;
});

const virtualizer = useVirtualizer(
  computed(() => ({
    count: cards.value.length,
    getScrollElement: () => scroll.value ?? null,
    getItemKey: (index: number) => `${page.value?.generation.id}:${cards.value[index]!.position}`,
    estimateSize: () => 84,
    scrollMargin: scrollMargin.value,
    overscan: 3,
    observeElementRect: observeChatRect,
    measureElement: measureChatElement,
    useAnimationFrameWithResizeObserver: true,
    anchorTo: 'start' as const,
    followOnAppend: false,
  })),
);

interface ProjectedRow {
  preview: string;
  tool: ToolRowSummary | null;
  bytes: number;
  fixed: boolean;
}
const projectionCache = new WeakMap<object, Map<string, ProjectedRow>>();
function projectCard(card: CardItem): ProjectedRow {
  if (card.tools) {
    const count = card.toolCount ?? 0;
    const bytes = isFullEntry(card.entry) ? generationMessageBytes(card.entry.message) : 0;
    return { preview: tr(`${count} 个工具`, `${count} tools`), tool: null, bytes, fixed: false };
  }
  const dirKey = `${intlLocale()}:${props.workingDirectory ?? ''}`;
  let byDir = projectionCache.get(card.entry);
  if (byDir?.has(dirKey)) return byDir.get(dirKey)!;

  let projected: ProjectedRow;
  if (isFullEntry(card.entry)) {
    const message = card.entry.message;
    const tool = generationToolSummary(message, props.workingDirectory);
    const preview = (tool?.preview ?? generationMessagePreview(message, props.workingDirectory)).slice(0, 320);
    projected = {
      preview,
      tool,
      bytes: generationMessageBytes(message),
      fixed: entryFixed(card.entry, card.role),
    };
  } else {
    const tool = card.entry.tool
      ? formatSummaryTool(card.role, card.entry.tool, card.entry.preview, props.workingDirectory)
      : null;
    const preview = (
      tool?.preview ?? formatSummaryPreview(card.role, card.entry.preview, props.workingDirectory)
    ).slice(0, 320);
    projected = {
      preview,
      tool,
      bytes: card.entry.bytes,
      fixed: !!card.entry.fixed,
    };
  }
  if (!byDir) {
    byDir = new Map();
    projectionCache.set(card.entry, byDir);
  }
  byDir.set(dirKey, projected);
  return projected;
}

const visible = computed(() =>
  virtualizer.value.getVirtualItems().map((row) => {
    const card = cards.value[row.index]!;
    const projected = projectCard(card);
    const previous = cards.value[row.index - 1];
    const next = cards.value[row.index + 1];
    const paired = (neighbor: CardItem | undefined) => {
      if (!projected.tool || !neighbor || Math.abs(card.position - neighbor.position) !== 1) return false;
      const call = entryCallId(card.entry);
      if (!call) return false;
      const expected = card.role === 'ToolUse' ? 'ToolResult' : card.role === 'ToolResult' ? 'ToolUse' : '';
      return !!expected && neighbor.role === expected && entryCallId(neighbor.entry) === call;
    };
    return {
      ...card,
      row,
      ...projected,
      linkBefore: paired(previous),
      linkAfter: paired(next),
    };
  }),
);

function buildEntryDetail(card: CardItem, full: api.GenerationEntry): DetailState {
  const label = roles.value[card.role]?.label ?? card.role;
  const message = full.message;
  const result = generationToolResult(message);
  const tool = message.ToolUse ?? message.ToolResult;
  resultView.value = result ? 'model' : 'text';
  return {
    title: `${label} · #${card.position}`,
    text: result ? '' : generationText(message),
    json: JSON.stringify(full, null, 2),
    result: result ?? undefined,
    entryId: full.id,
    position: card.position,
    tool: tool?.name,
    callId: tool?.call_id,
    recordedAt: full.recorded_at,
    bytes: generationMessageBytes(message),
    markdown: card.role === 'User' || card.role === 'Assistant',
  };
}

function buildToolsDetail(tools: unknown): DetailState {
  resultView.value = 'json';
  const label = roles.value.Tools?.label ?? 'Tools';
  return {
    title: label,
    text: '',
    json: JSON.stringify(tools ?? [], null, 2),
    position: -1,
    tools: true,
    generationId: page.value?.generation.id,
    bytes: generationMessageBytes({ Tools: tools ?? [] }),
  };
}

function closeDetail() {
  detailVersion++;
  detailController.abort();
  detail.value = null;
}

async function loadEntryDetail(card: CardItem) {
  detailController.abort();
  detailController = new AbortController();
  const own = ++detailVersion;
  const signal = detailController.signal;
  const label = roles.value[card.role]?.label ?? card.role;
  const summary = !isFullEntry(card.entry) ? card.entry : null;
  detail.value = {
    title: `${label} · #${card.position}`,
    text: '',
    json: '',
    loading: true,
    entryId: card.entry.id,
    position: card.position,
    tool: summary?.tool?.name,
    callId: summary?.tool?.call_id ?? undefined,
    recordedAt: card.entry.recorded_at,
    bytes: summary?.bytes,
    markdown: card.role === 'User' || card.role === 'Assistant',
  };
  try {
    const full = await api.sessionEntry(props.sessionId, card.entry.id, { signal });
    if (own !== detailVersion) return;
    cacheEntry(full);
    detail.value = buildEntryDetail(card, full);
  } catch (e) {
    if (own !== detailVersion) return;
    if (detail.value) {
      detail.value = { ...detail.value, loading: false, error: describeError(e).message };
    }
  }
}

async function loadGenerationDetail(generationId: number, toolsOnly: boolean) {
  detailController.abort();
  detailController = new AbortController();
  const own = ++detailVersion;
  const signal = detailController.signal;
  resultView.value = 'json';
  detail.value = {
    title: toolsOnly ? (roles.value.Tools?.label ?? 'Tools') : tr('上下文配置', 'Context configuration'),
    text: '',
    json: '',
    loading: true,
    position: toolsOnly ? -1 : undefined,
    tools: toolsOnly,
    generationId,
  };
  try {
    const full = await api.sessionGeneration(props.sessionId, generationId, { signal });
    if (own !== detailVersion) return;
    cacheGeneration(full);
    if (page.value?.generation.id === full.id) {
      page.value = { ...page.value, generation: full };
    }
    detail.value = toolsOnly
      ? buildToolsDetail(full.config?.tools)
      : {
          title: tr('上下文配置', 'Context configuration'),
          text: '',
          json: JSON.stringify(full, null, 2),
          generationId: full.id,
        };
  } catch (e) {
    if (own !== detailVersion) return;
    if (detail.value) {
      detail.value = { ...detail.value, loading: false, error: describeError(e).message };
    }
  }
}

function retryDetail() {
  const current = detail.value;
  if (!current) return;
  if (current.generationId != null && (current.tools || current.position == null)) {
    void loadGenerationDetail(current.generationId, !!current.tools);
    return;
  }
  const card = cards.value.find((c) => c.position === current.position);
  if (card) void loadEntryDetail(card);
}

function read(card: CardItem) {
  if (card.tools) {
    const gen = page.value?.generation;
    const cached = gen ? generationCache.get(gen.id) : undefined;
    const tools = isFullEntry(card.entry) ? card.entry.message.Tools : (cached?.config?.tools ?? gen?.config?.tools);
    if (Array.isArray(tools)) {
      detailVersion++;
      detailController.abort();
      detail.value = buildToolsDetail(tools);
    } else if (gen) {
      void loadGenerationDetail(gen.id, true);
    }
    return;
  }
  if (isFullEntry(card.entry)) {
    detailVersion++;
    detailController.abort();
    detail.value = buildEntryDetail(card, card.entry);
    return;
  }
  const cached = entryCache.get(card.entry.id);
  if (cached) {
    detailVersion++;
    detailController.abort();
    detail.value = buildEntryDetail(card, cached);
    return;
  }
  void loadEntryDetail(card);
}

async function moveDetail(offset: number) {
  const current = detail.value;
  const index = detailIndex.value;
  if (index < 0 || index + offset < 0) return;
  while (offset > 0 && canGoNext.value && !cards.value[index + offset] && !busy.value && !error.value) {
    await more();
    if (detail.value !== current) return;
  }
  const card = cards.value[index + offset];
  if (card) read(card);
}
function detailKey(event: KeyboardEvent) {
  if (
    event.defaultPrevented ||
    event.target !== event.currentTarget ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    window.getSelection()?.toString()
  )
    return;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault();
    void moveDetail(event.key === 'ArrowUp' ? -1 : 1);
  }
}
function readConfig() {
  if (!page.value) return;
  const gen = page.value.generation;
  const full = gen.config ? gen : generationCache.get(gen.id);
  if (full?.config) {
    detailVersion++;
    detailController.abort();
    resultView.value = 'json';
    detail.value = {
      title: tr('上下文配置', 'Context configuration'),
      text: '',
      json: JSON.stringify(full, null, 2),
      generationId: full.id,
    };
  } else {
    void loadGenerationDetail(gen.id, false);
  }
}
function measure(element: unknown) {
  if (element) virtualizer.value.measureElement(element as HTMLElement);
}
function begin() {
  controller.abort();
  controller = new AbortController();
  busy.value = true;
  error.value = '';
  return ++version;
}
function activeKinds(): string[] | undefined {
  if (kind.value) return undefined;
  if (quick.value === 'dialogue') return ['User', 'Assistant'];
  if (quick.value === 'tools') return ['ToolUse', 'ToolResult'];
  return undefined;
}
async function fetchPage(id: number | 'active', start: number, signal: AbortSignal, limit = 20) {
  const result = await api.sessionGenerationStructure(
    props.sessionId,
    id,
    {
      start,
      limit,
      kind: kind.value && kind.value !== 'Tools' ? kind.value : undefined,
      kinds: activeKinds(),
      origin: origin.value || undefined,
      order: reversed.value ? 'desc' : undefined,
      view: 'summary',
    },
    { signal },
  );
  cacheGeneration(result.generation);
  return result;
}
function merge(first: api.GenerationStructure, next: api.GenerationStructure) {
  // A standby can replace its membership while loading. Do not splice two different lists.
  if (JSON.stringify(first.generation.entries) !== JSON.stringify(next.generation.entries))
    throw new Error(tr('上下文已更新，请刷新。', 'Context changed; refresh to reload.'));
  return {
    ...next,
    start: 0,
    items: [...first.items, ...next.items],
    positions: [...first.positions, ...next.positions],
  };
}
async function replace(keepPosition = false) {
  if (selected.value == null) return;
  const own = begin();
  const offset = scroll.value?.scrollTop ?? 0;
  const id = selected.value;
  const signal = controller.signal;
  if (!keepPosition) {
    virtualizer.value.scrollToOffset(0);
    if (scroll.value) scroll.value.scrollTop = 0;
  }
  const loadedCount = keepPosition ? (page.value?.items.length ?? 0) : 0;
  const initialLimit = keepPosition && loadedCount > 20 ? Math.min(100, loadedCount) : 20;
  const target = keepPosition && kind.value !== 'Tools' ? page.value?.positions.at(-1) : undefined;
  retry = () => {
    void replace(keepPosition);
  };
  try {
    let result = await fetchPage(id, 0, signal, initialLimit);
    while (own === version && target != null && result.next != null) {
      const last = result.positions.at(-1);
      if (last != null && (reversed.value ? last <= target : last >= target)) break;
      result = merge(result, await fetchPage(id, result.next, signal, 100));
    }
    if (own !== version) return;
    page.value = result;
    generations.value = generations.value.map((g) => (g.id === result.generation.id ? result.generation : g));
    await nextTick();
    if (!keepPosition) virtualizer.value.scrollToOffset(0);
    if (scroll.value) scroll.value.scrollTop = keepPosition ? offset : 0;
  } catch (e) {
    if (own === version) error.value = String(e);
  } finally {
    if (own === version) busy.value = false;
  }
}
async function fetchAllGenerations(own: number, signal: AbortSignal) {
  const list: api.StoredGeneration[] = [];
  let cursor: number | null = 0;
  while (cursor !== null) {
    const result = await api.sessionGenerations(props.sessionId, cursor, { signal }, 'summary');
    if (own !== version) return null;
    list.push(...result.items);
    cursor = result.next != null && result.next > cursor ? result.next : null;
  }
  return list;
}
async function refresh() {
  entryCache.clear();
  generationCache.clear();
  const own = begin();
  const signal = controller.signal;
  retry = () => {
    void refresh();
  };
  try {
    const canParallelInitial = selected.value == null && !page.value && kind.value !== 'Tools';
    if (canParallelInitial) {
      const [listResult, activeResult] = await Promise.allSettled([
        fetchAllGenerations(own, signal),
        fetchPage('active', 0, signal, 20),
      ]);
      if (own !== version) return;
      if (listResult.status === 'rejected') throw listResult.reason;
      const list = listResult.value;
      if (!list) return;
      generations.value = list;
      const defaultId = list.find((g) => g.status === 'Active')?.id ?? list[0]?.id;
      if (
        activeResult.status === 'fulfilled' &&
        activeResult.value?.generation &&
        typeof activeResult.value.generation.id === 'number' &&
        list.some((g) => g.id === activeResult.value.generation.id)
      ) {
        selected.value = activeResult.value.generation.id;
        page.value = activeResult.value;
        generations.value = list.map((g) =>
          g.id === activeResult.value.generation.id ? activeResult.value.generation : g,
        );
        busy.value = false;
        return;
      }
      selected.value = defaultId;
      if (selected.value != null) await replace(false);
      else {
        page.value = undefined;
        busy.value = false;
      }
      return;
    }

    const list = await fetchAllGenerations(own, signal);
    if (!list || own !== version) return;
    generations.value = list;
    selected.value = list.some((g) => g.id === selected.value)
      ? selected.value
      : (list.find((g) => g.status === 'Active')?.id ?? list[0]?.id);
    if (selected.value != null) await replace(!!page.value);
    else {
      page.value = undefined;
      busy.value = false;
    }
  } catch (e) {
    if (own === version) {
      error.value = String(e);
      busy.value = false;
    }
  }
}
async function more() {
  if (!props.active || busy.value || error.value || !page.value || page.value.next == null || kind.value === 'Tools')
    return;
  const previous = page.value;
  const own = begin();
  retry = () => {
    error.value = '';
    void more();
  };
  try {
    const result = await fetchPage(previous.generation.id, previous.next!, controller.signal);
    if (own !== version) return;
    if (result.next != null && (reversed.value ? result.next >= previous.next! : result.next <= previous.next!))
      throw new Error('Non-advancing generation cursor');
    page.value = merge(previous, result);
  } catch (e) {
    if (own === version) error.value = String(e);
  } finally {
    if (own === version) busy.value = false;
  }
}
watch(
  () => [virtualizer.value.getVirtualItems().at(-1)?.index, cards.value.length, page.value?.next, busy.value],
  () => {
    const last = virtualizer.value.getVirtualItems().at(-1)?.index;
    if (!cards.value.length || (last != null && last >= cards.value.length - 4)) void more();
  },
  { flush: 'post' },
);
function selectGeneration(value: string) {
  selected.value = Number(value);
  closeDetail();
  page.value = undefined;
  void replace();
}
function selectKind(value: string) {
  kind.value = value === 'all' ? '' : value;
  quick.value = 'all';
  closeDetail();
  page.value = undefined;
  void replace();
}
function selectQuick(value: string) {
  quick.value = value;
  kind.value = '';
  closeDetail();
  page.value = undefined;
  void replace();
}
function selectOrigin(value: string) {
  origin.value = value === 'all' ? '' : value;
  closeDetail();
  page.value = undefined;
  void replace();
}
function onFilterMenuSelect(key: string) {
  if (key.startsWith('quick:')) selectQuick(key.slice(6));
  else if (key.startsWith('kind:')) selectKind(key.slice(5));
  else if (key.startsWith('origin:')) selectOrigin(key.slice(7));
  else if (key === 'reset') {
    kind.value = '';
    origin.value = '';
    quick.value = 'all';
    closeDetail();
    page.value = undefined;
    void replace();
  }
}
function toggleOrder() {
  reversed.value = !reversed.value;
  closeDetail();
  page.value = undefined;
  void replace();
}
watch(
  () => props.sessionId,
  () => {
    controller.abort();
    detailController.abort();
    version++;
    detailVersion++;
    entryCache.clear();
    generationCache.clear();
    generations.value = [];
    page.value = undefined;
    selected.value = undefined;
    kind.value = '';
    origin.value = '';
    reversed.value = false;
    quick.value = 'all';
    detail.value = null;
    busy.value = false;
    error.value = '';
    if (props.active) void refresh();
  },
  { immediate: true },
);
watch(
  () => props.active,
  (isActive) => {
    if (!isActive) return;
    if (!generations.value.length && !busy.value) void refresh();
    void nextTick(() => refreshChatViewport(virtualizer.value, false));
  },
);
onBeforeUnmount(() => {
  version++;
  detailVersion++;
  controller.abort();
  detailController.abort();
});
</script>

<template>
  <section v-show="active" class="generation-inspector" :aria-label="tr('上下文', 'Context')">
    <div v-if="!isMobile" ref="desktopToolbar"></div>
    <p v-if="error" role="alert">
      {{ error }} <button class="btn ghost sm" @click="retry()">{{ tr('重试', 'Retry') }}</button>
    </p>
    <div class="generation-card-frame">
      <div ref="scroll" class="generation-cards" :aria-busy="busy">
        <Teleport :to="desktopToolbar" :disabled="isMobile || !desktopToolbar">
          <div ref="toolbar" class="generation-toolbar">
            <div class="generation-bar">
              <div class="generation-bar-start">
                <SelectField
                  class="generation-picker"
                  :model-value="String(selected ?? '')"
                  :options="generationOptions"
                  :disabled="busy"
                  aria-label="Generation"
                  :title="
                    page
                      ? `#${page.generation.id} · ${status(page.generation.status)} · ${tr(`${page.count} 条`, `${page.count} entries`)}`
                      : undefined
                  "
                  :placeholder="tr('选择代次', 'Select generation')"
                  @update:model-value="selectGeneration"
                >
                  <template #icon="{ option }">
                    <span
                      v-if="option"
                      class="generation-dot"
                      :data-status="generationStatusMap.get(option.value)"
                      aria-hidden="true"
                    />
                  </template>
                </SelectField>
                <span v-if="page" class="generation-count">{{
                  isMobile ? page.count : tr(`${page.count} 条`, `${page.count}`)
                }}</span>
              </div>
              <div class="generation-bar-end">
                <SelectField
                  v-if="page && !isMobile"
                  class="generation-quick"
                  segmented="always"
                  :model-value="kind ? '' : quick"
                  :options="quickOptions"
                  :aria-label="tr('快捷筛选', 'Quick filters')"
                  :disabled="busy"
                  @update:model-value="selectQuick"
                />
                <div class="generation-actions">
                  <Menu
                    :items="filterMenuItems"
                    :label="tr('筛选', 'Filter')"
                    :disabled="busy"
                    align="end"
                    @select="onFilterMenuSelect"
                  >
                    <template #trigger>
                      <button
                        type="button"
                        class="btn ghost icon-only generation-filter-toggle"
                        :disabled="busy"
                        :aria-label="tr('筛选', 'Filter')"
                        :data-hint="tr('筛选', 'Filter')"
                        :data-filtered="hasMenuFilter"
                      >
                        <Icon name="filter" :size="15" />
                      </button>
                    </template>
                  </Menu>
                  <button
                    type="button"
                    class="btn ghost icon-only generation-order"
                    :disabled="selected == null"
                    :aria-pressed="reversed"
                    :aria-label="tr('倒序', 'Reverse order')"
                    :data-hint="reversed ? tr('当前从新到旧', 'Newest first') : tr('倒序显示', 'Show newest first')"
                    @click="toggleOrder"
                  >
                    <Icon name="arrow-down" :size="15" />
                  </button>
                  <Menu
                    v-if="isMobile"
                    :items="[
                      { key: 'config', label: tr('查看配置', 'View configuration'), icon: 'tune', disabled: !page },
                      { key: 'refresh', label: tr('刷新', 'Refresh'), icon: 'refresh-cw', disabled: busy },
                    ]"
                    :label="tr('更多操作', 'More actions')"
                    @select="(key) => (key === 'config' ? readConfig() : refresh())"
                  >
                    <Icon name="ellipsis-vertical" :size="16" />
                  </Menu>
                  <button
                    v-if="!isMobile"
                    class="btn ghost icon-only"
                    :disabled="!page"
                    :aria-label="tr('查看配置', 'View configuration')"
                    :data-hint="tr('查看配置', 'View configuration')"
                    @click="readConfig"
                  >
                    <Icon name="tune" :size="15" />
                  </button>
                  <button
                    v-if="!isMobile"
                    class="btn ghost icon-only generation-refresh"
                    :disabled="busy"
                    :aria-label="tr('刷新', 'Refresh')"
                    :data-hint="tr('刷新', 'Refresh')"
                    @click="refresh"
                  >
                    <Icon name="refresh-cw" :size="15" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Teleport>
        <p v-if="!busy && !error && !generations.length" class="hint">
          {{ tr('暂无上下文记录', 'No context recorded yet') }}
        </p>
        <p v-else-if="page && page.next == null && !cards.length" class="hint">
          {{ tr('没有符合条件的条目', 'No matching entries') }}
        </p>
        <div class="generation-space" :style="{ height: virtualizer.getTotalSize() + 'px' }">
          <div
            v-for="card in visible"
            :key="String(card.row.key)"
            :ref="measure"
            :data-index="card.row.index"
            class="generation-virtual-row"
            :style="{ transform: 'translateY(' + (card.row.start - scrollMargin) + 'px)' }"
          >
            <div
              v-if="page!.generation.compaction_cursor > 0 && card.position === page!.generation.compaction_cursor"
              class="generation-boundary"
              :class="{ 'boundary-after': reversed }"
            >
              {{ tr('压缩游标', 'Compaction cursor') }}
            </div>
            <button
              type="button"
              class="generation-entry"
              :data-role="card.role"
              :class="{ 'tool-entry': card.tool, 'link-before': card.linkBefore, 'link-after': card.linkAfter }"
              @click="read(card)"
            >
              <span class="generation-role-mark">
                <Icon
                  class="generation-role-icon"
                  :name="card.tool ? toolIcon(card.tool.name) : (roles[card.role]?.icon ?? 'file')"
                  :size="16"
                />
              </span>
              <span class="generation-entry-body">
                <span class="generation-entry-head">
                  <strong>{{ roles[card.role]?.label ?? card.role }}</strong>
                  <span v-if="card.tool?.name" class="generation-tool-name">{{ card.tool.name }}</span>
                  <span v-if="!card.tools" class="generation-position">#{{ card.position }}</span>
                  <span
                    v-if="card.tool?.status"
                    class="generation-chip tool-status"
                    :class="{ failed: card.tool.failed }"
                    >{{ card.tool.status }}</span
                  >
                  <span v-if="card.fixed" class="generation-chip">{{ tr('固定指令', 'Pinned') }}</span>
                  <span v-if="card.entry.origin === 'Summary'" class="generation-chip">{{
                    tr('摘要', 'Summary')
                  }}</span>
                </span>
                <span v-if="card.preview" class="generation-preview">{{ card.preview }}</span>
              </span>
              <span class="generation-entry-tail">
                <span
                  v-if="!card.tools || card.bytes > 0"
                  class="generation-size"
                  :class="{ large: card.bytes > 20 * 1024 }"
                  :title="tr('条目估算大小', 'Estimated entry size')"
                  >{{ fmtBytes(card.bytes) }}</span
                >
                <Icon name="chevron-right" :size="14" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
  <Modal v-if="detail && active" :open="true" :page="isMobile" wide :title="detail.title" @close="closeDetail">
    <template #actions>
      <template v-if="detail.position != null">
        <button
          class="btn ghost icon-only"
          :disabled="detailIndex <= 0"
          :aria-label="tr('上一条', 'Previous entry')"
          @click="moveDetail(-1)"
        >
          <Icon name="chevron-up" :size="16" />
        </button>
        <button
          class="btn ghost icon-only"
          :disabled="!canGoNext || busy"
          :aria-label="tr('下一条', 'Next entry')"
          @click="moveDetail(1)"
        >
          <Icon name="chevron-down" :size="16" />
        </button>
      </template>
      <CopyButton v-if="!detail.loading && !detail.error" :text="detailText" />
    </template>
    <div v-if="detail.position != null" class="generation-detail-meta">
      <strong v-if="detail.tool" class="generation-tool-name">{{ detail.tool }}</strong>
      <span v-if="detail.recordedAt">{{ fmtDateTime(detail.recordedAt) }}</span>
      <span v-if="detail.bytes != null" :title="tr('条目估算大小', 'Estimated entry size')">{{
        fmtBytes(detail.bytes)
      }}</span>
      <code v-if="detail.callId" class="generation-call-id">{{ detail.callId }}</code>
    </div>
    <div class="generation-detail-body" tabindex="0" @keydown="detailKey">
      <p v-if="detail.loading" class="hint">{{ tr('正在加载完整内容…', 'Loading full content…') }}</p>
      <p v-else-if="detail.error" role="alert">
        {{ detail.error }} <button class="btn ghost sm" @click="retryDetail()">{{ tr('重试', 'Retry') }}</button>
      </p>
      <template v-else>
        <div v-if="detail.result || (detail.text && detail.text !== detail.json)" class="generation-result-tabs">
          <SelectField
            segmented
            v-model="resultView"
            :aria-label="tr('内容格式', 'Content format')"
            :options="
              detail.result
                ? [
                    { value: 'model', label: tr('模型可见结果', 'Model-visible result') },
                    { value: 'execution', label: tr('执行数据', 'Execution data') },
                    { value: 'json', label: 'JSON' },
                  ]
                : [
                    { value: 'text', label: tr('正文', 'Text') },
                    ...(detail.markdown ? [{ value: 'markdown', label: tr('预览', 'Preview') }] : []),
                    { value: 'json', label: 'JSON' },
                  ]
            "
          />
        </div>
        <p v-if="resultView === 'model' && !detailText.trim()" class="hint">{{ emptyModelResult }}</p>
        <Markdown v-else-if="resultView === 'markdown'" :text="detailText" />
        <pre v-else-if="highlighted" class="generation-full-text code code-highlight" v-html="highlighted" />
        <pre v-else class="generation-full-text" :class="{ code: resultView !== 'text' }">{{ detailText }}</pre>
      </template>
    </div>
  </Modal>
</template>
<style scoped>
.generation-inspector {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.generation-toolbar {
  container-type: inline-size;
  margin-bottom: 8px;
}
.generation-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.generation-bar-start {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.generation-bar-end {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  min-width: 0;
}
.generation-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.generation-actions :deep(.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.generation-bar :deep(.generation-picker.control-select) {
  width: auto;
  flex: none;
  min-width: 0;
  max-width: 100%;
  height: 32px;
  min-height: 32px;
  padding: 0 8px 0 10px;
  gap: 6px;
  border-radius: 10px;
  background: var(--bg-raised);
  border: 1px solid var(--line);
  font: 500 12.5px/1.35 var(--font);
  font-variant-numeric: tabular-nums;
  color: var(--fg);
}
.generation-bar :deep(.generation-picker.control-select:hover) {
  background: var(--bg-hover);
  border-color: var(--line-strong);
}
.generation-bar :deep(.generation-picker.control-select[data-state='open']) {
  background: var(--bg-hover);
  border-color: var(--accent);
}
.generation-bar :deep(.generation-picker .select-option-label) {
  gap: 7px;
}
.generation-bar :deep(.generation-picker svg) {
  width: 14px;
  height: 14px;
}
.generation-dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--fg-faint);
}
.generation-dot[data-status='Active'] {
  background: var(--ok);
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--ok) 22%, transparent);
}
.generation-dot[data-status='Standby'] {
  background: var(--warn);
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--warn) 22%, transparent);
}
.generation-count {
  font-size: 12px;
  color: var(--fg-subtle);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
@container (max-width: 455px) {
  .generation-count {
    display: none;
  }
}
.generation-toolbar :deep(.generation-quick.choice-capsule) {
  flex: none;
  padding: 2px;
  border-radius: 10px;
}
.generation-toolbar :deep(.generation-quick.choice-capsule > button) {
  height: 28px;
  min-height: 28px;
  padding: 0 9px;
  border-radius: 8px;
  font-size: 12px;
}
.generation-order :deep(.icon) {
  transition: transform var(--dur-fast);
}
.generation-order[aria-pressed='true'] :deep(.icon) {
  transform: rotate(180deg);
}
.generation-order[aria-pressed='true'],
.generation-filter-toggle[data-filtered='true'] {
  color: var(--accent);
  background: var(--accent-soft);
}
.generation-entry-head {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--fg-subtle);
  font-size: 12px;
}
.generation-card-frame {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: clip;
  background: var(--bg-raised);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.generation-cards {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  overflow-anchor: none;
}
.generation-cards::-webkit-scrollbar-track:vertical {
  margin: 8px 0;
}
.generation-cards::-webkit-scrollbar-thumb {
  border-color: transparent;
  background-clip: padding-box;
}
.generation-cards > .hint {
  padding: 8px 12px;
}
@media (max-width: 899px) {
  .generation-card-frame {
    background: var(--bg-group);
    border: 0;
    border-radius: 16px;
  }
  .generation-cards {
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }
  .generation-toolbar {
    margin-bottom: 0;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
  }
  .generation-bar :deep(.generation-picker.control-select) {
    height: 34px;
    min-height: 34px;
    font-size: 13px;
  }
  .generation-actions :deep(.icon-only) {
    width: 34px;
    height: 34px;
    min-height: 34px;
    border-radius: 9px;
  }
  .generation-count {
    display: inline;
  }
}
.generation-space {
  position: relative;
}
.generation-virtual-row {
  position: absolute;
  inset: 0 0 auto;
  display: flex;
  flex-direction: column;
}
.generation-entry {
  position: relative;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  column-gap: 8px;
  width: 100%;
  padding: 12px 10px;
  text-align: start;
  font: inherit;
  color: var(--fg);
  background: transparent;
  border: 0;
  border-bottom: 1px solid var(--line);
  cursor: pointer;
}
.generation-entry.tool-entry {
  align-items: center;
  padding-block: 7px;
}
.generation-entry.link-before::before,
.generation-entry.link-after::after {
  content: '';
  position: absolute;
  left: 22px;
  height: 50%;
  border-left: 2px solid var(--line);
  pointer-events: none;
}
.generation-entry.link-before::before {
  top: 0;
}
.generation-entry.link-after::after {
  bottom: 0;
}

@media (hover: hover) {
  .generation-entry:hover {
    background: var(--bg-hover);
  }
}
.generation-entry-head strong {
  font-size: 14px;
  color: var(--fg);
  font-weight: 600;
}
.generation-entry-head {
  flex-wrap: wrap;
  row-gap: 2px;
}
.tool-entry .generation-entry-head strong {
  font-size: 12px;
  color: var(--fg-muted);
}
.generation-role-mark {
  position: relative;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--bg-sunken);
  color: var(--fg-subtle);
}
.generation-entry[data-role='User'] .generation-role-mark {
  background: var(--accent-soft);
  color: var(--accent);
}
.generation-entry[data-role='Assistant'] .generation-role-mark {
  color: var(--fg);
}
.generation-tool-name {
  min-width: 0;
  max-width: 60%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-family: var(--mono);
}
.generation-position,
.generation-size,
.generation-chip {
  font-variant-numeric: tabular-nums;
}
.generation-chip {
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--bg-sunken);
  line-height: 1.35;
  white-space: nowrap;
}
.generation-chip.failed {
  color: var(--err);
}
.generation-entry-tail {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 24px;
  color: var(--fg-subtle);
  font: 11px var(--mono);
  white-space: nowrap;
}
.generation-size.large {
  color: var(--warn);
}
.generation-boundary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 11px;
  color: var(--fg-subtle);
  background: var(--bg-sunken);
}
.generation-boundary.boundary-after {
  order: 1;
}
.generation-boundary::before,
.generation-boundary::after {
  content: '';
  flex: 1;
  border-top: 1px dashed var(--line-strong);
}
.generation-preview {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin-top: 5px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--fg-muted);
  overflow-wrap: anywhere;
}
.generation-entry[data-role='User'] .generation-preview,
.generation-entry[data-role='Assistant'] .generation-preview {
  color: var(--fg);
}
.tool-entry .generation-preview {
  display: block;
  margin-top: 2px;
  font: 12px/1.5 var(--mono);
  white-space: nowrap;
  text-overflow: ellipsis;
}
.generation-result-tabs {
  margin-bottom: 12px;
}
.generation-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--line);
  font-size: 12px;
  color: var(--fg-subtle);
}
.generation-call-id {
  user-select: all;
  overflow-wrap: anywhere;
}
.generation-full-text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: inherit;
  line-height: 1.65;
}
.generation-full-text.code {
  font: 13px/1.6 var(--mono);
}
</style>
