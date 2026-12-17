<script setup lang="ts">
import { vNotificationPull } from '../../ui/notificationPull.ts';
import { sessionPackageActions } from './sessionPackages.ts';
import { drawerWorkspaceWidth } from '../../ui/composables/useSidebarResize.ts';
import { hasDeviceBrowser, sidebarViews, type SessionPanel } from './sidebarViews.ts';
import { btwSession } from '../../domain/chat/btwSessions.ts';
import { replyContextKey } from '../../domain/references/context.ts';
import { validReference, type ReplyReference, type ReplyLink } from '../../core/replyReferences.ts';
import { replyLinks, replyMessage, sessionEnvironment } from '../../core/api/endpoints.ts';
import { addBookmarkPreview } from './useLibraryBookmarks.ts';
import { resolveEnvironmentMention } from '../../core/blobMentions.ts';
import { inlineImageKey } from '../../domain/media/useOpenImage.ts';
import { fileMentionKey } from '../../domain/references/useFileMention.ts';
import { bus } from '../../core/bus.ts';
import { toast } from '../../ui/toast.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { sessionNaming } from '../../core/state/sessionNaming.ts';
import SessionListAction, { type ActionTarget } from './SessionListAction.vue';
import FadeText from '../../ui/components/FadeText.vue';
import ModelEffortChip from '../../domain/providers/ModelEffortChip.vue';
import { modelLabel } from '../../domain/providers/modelLabel.ts';
import { backFromChat, previousChatVisit } from '../shell/sessionNavigation.ts';
import { sessionPanelCloseKey, sessionPanelElementsKey } from '../../domain/chat/sessionPanel.ts';
import Hint from '../../ui/components/Hint.vue';
import { useShortcutHint } from '../../ui/composables/useShortcutHint.ts';
// Chat surface: top bar (desktop information/settings / mobile back+menu), log,
// composer, and a shared sidebar for session actions. Opening session
// actions never rebuilds the conversation.
import {
  computed,
  nextTick,
  onBeforeUnmount,
  provide,
  shallowRef,
  ref,
  watch,
  type ComponentPublicInstance,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { i18n } from '../../core/i18n/index.ts';
import { chat } from '../../core/state/chatSlice.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import ChatLog from './ChatLog.vue';
import SessionCommands from './SessionCommands.vue';
import { skillContext, type PanelCommand } from './sessionCommands.ts';
const commandsRef = ref<InstanceType<typeof SessionCommands>>();
const logRef = ref<InstanceType<typeof ChatLog>>();
import Composer from '../../domain/chat/Composer.vue';
import QueueDock from './QueueDock.vue';
import { useComposerHeight } from '../../domain/chat/useComposerHeight.ts';
import ModelSettings from './ModelSettings.vue';
import ReasoningSettings from './ReasoningSettings.vue';
import { useResolvedEffort } from './useResolvedEffort.ts';
import { effortLabel } from './reasoningLabels.ts';
import { sessions, sessionTitle } from '../../core/state/sessionsSlice.ts';
import { sessionSelectionChange } from './useSessionSelection.ts';
import { touchButton } from '../../ui/touchButton.ts';
import { prefersReducedMotion } from '../../ui/motion/reducedMotion.ts';
import { useWorkspaceState } from '../../ui/composables/useWorkspaceState.ts';
import { useBackgroundTaskCount } from './useBackgroundTaskCount.ts';
import SessionSidePane from './SessionSidePane.vue';
import type { QuickFileSelection } from './usePaletteFiles.ts';
import type { StoredAttachmentReference } from '../../core/attachments.ts';
import { openLocalMention, type LibraryTarget } from './libraryTarget.ts';

const backTouch = touchButton();
const panelClose = shallowRef<(() => void) | null>(null);
provide(sessionPanelCloseKey, panelClose);
const panelButtons = new Map<string, HTMLElement>();
function rememberPanelButton(key: string, element: Element | ComponentPublicInstance | null) {
  if (element instanceof HTMLElement) panelButtons.set(key, element);
  else panelButtons.delete(key);
}
provide(sessionPanelElementsKey, {
  anchor: () => panelButtons.get(panelKey.value) ?? null,
  contains: (target) => [...panelButtons.values()].some((button) => button.contains(target)),
});
const route = useRoute();
const router = useRouter();
const isMobile = useIsMobile();

const id = computed(() =>
  ['chat', 'chat-info', 'chat-settings'].includes(String(route.name)) ? (route.params.id as string) : '',
);
const taskPanelOpen = ref(false);
const backgroundTaskCount = useBackgroundTaskCount(id, () => taskPanelOpen.value);
type SessionTab = 'info' | 'settings';

const routeTab = computed<SessionTab | null>(() => {
  const n = route.name as string;
  return n === 'chat-info' ? 'info' : n === 'chat-settings' ? 'settings' : null;
});
let openedSession: string | undefined;
watch(
  id,
  (next, prior) => {
    if (next) {
      openedSession = next;
      const visit = router.options.history.state.subagentVisit;
      const returning =
        visit && typeof visit === 'object' && !Array.isArray(visit) && visit.parent === next && visit.child === prior;
      const opened = chat.open(next);
      if (returning) {
        router.options.history.replace(route.fullPath, { subagentVisit: null });
        void nextTick(() => {
          if (id.value === next) openSidebar('subagents');
        });
        if (visit.reading)
          void opened.then(async () => {
            await nextTick();
            if (id.value === next) void logRef.value?.restoreReading(visit.reading);
          });
      }
    } else if (chat.sessionId.value === openedSession) {
      chat.close();
      openedSession = undefined;
    }
  },
  { immediate: true },
);

// A session that is gone leaves a phone on its home page, and a desktop on a new chat beside the list.
watch(chat.missingSessionId, (missingId) => {
  if (missingId && missingId === id.value) {
    void router.replace({ name: isMobile.value ? 'sessions' : 'new-chat' });
  }
});

const snapshot = computed(() => chat.snapshot.value);
const parentId = computed(() => (snapshot.value?.id === id.value ? snapshot.value.parent_id : null));
const backLabel = computed(() => {
  const previous = previousChatVisit(router);
  if (!parentId.value || (previous && previous.params.id !== parentId.value)) return i18n.t('chatbar.back');
  const name = snapshot.value?.parent_name || parentId.value.slice(0, 8);
  return tr(`返回 #${name}`, `Return to #${name}`);
});
function navigateBack(event: MouseEvent) {
  if (!backTouch.acceptsClick(event)) return;
  backFromChat(router, parentId.value);
}

const changingSelection = computed(() => sessionSelectionChange(id.value));
const shownSelection = computed(() => changingSelection.value ?? snapshot.value);
const currentModelLabel = computed(() => modelLabel(shownSelection.value?.model || ''));
const renameTarget = ref<ActionTarget | null>(null);
const desktopCommandAction = computed(() =>
  isMobile.value ? [] : [{ key: 'commands', icon: 'command-palette', label: tr('快捷面板', 'Quick palette') }],
);
const titleActions = computed(() => [
  ...desktopCommandAction.value,
  { key: 'rename', icon: 'pencil', label: i18n.t('manage.rename') },
  { key: 'generate-name', icon: 'sparkles', label: tr('自动重命名', 'Auto rename') },
  { key: 'export', icon: 'download', label: tr('导出会话', 'Export session'), separator: true },
  {
    key: 'archive',
    icon: 'archive',
    label: snapshot.value?.children?.total ? i18n.t('tasks.archiveGroup') + '…' : tr('归档会话…', 'Archive session…'),
  },
]);
function titleAction(key: string) {
  const session = snapshot.value;
  if (!session || session.id !== id.value) return;
  if (key === 'archive' || key === 'export') sessionPackageActions[key]([session]);
  else if (key === 'commands') commandsRef.value?.open();
  else if (key === 'generate-name') void sessionNaming.generate(session.id);
  else if (key === 'rename') renameTarget.value = { id: session.id, name: session.name, kind: 'session' };
}
watch(id, () => {
  renameTarget.value = null;
});
const chatbar = ref<HTMLElement>();
const chatTitle = ref<HTMLElement>();
const sidebarToggle = ref<HTMLButtonElement>();
const pinCapacity = ref(0);
const workspace = ref<HTMLElement>();
const workspaceWidth = ref(Infinity);
watch(workspace, (element, _, onCleanup) => {
  if (!element) return;
  const observer = new ResizeObserver(([entry]) => (workspaceWidth.value = entry.contentRect.width));
  observer.observe(element);
  onCleanup(() => observer.disconnect());
});
// Measure the unfaded text, never the space left by the current set of pins.
// This keeps the cutoff stable as pins come and go, including after font loads.
watch(
  [chatbar, chatTitle, sidebarToggle, isMobile, () => snapshot.value?.id],
  ([bar, title, toggle, mobile], _, onCleanup) => {
    if (!bar || !title || !toggle || mobile) return;
    const name = title.querySelector<HTMLElement>('.name .fade-text-content');
    let available = 0;
    const observer = new ResizeObserver((entries) => {
      // The content box already excludes the side toggles. Back uses one icon slot.
      for (const entry of entries) if (entry.target === bar) available = entry.contentRect.width;
      const style = getComputedStyle(bar);
      const slot = toggle.offsetWidth + parseFloat(style.columnGap);
      const em = parseFloat(style.fontSize);
      // Let long labels fade before dropping shortcuts. Keep up to five em of title
      // and nine for the model and effort controls, rather than a full-length label.
      const labels =
        Math.min(name?.offsetWidth ?? Infinity, 5 * em) + parseFloat(getComputedStyle(title).columnGap) + 9 * em;
      pinCapacity.value = slot > 0 ? Math.max(0, Math.floor((available - labels) / slot)) : 0;
    });
    observer.observe(bar);
    observer.observe(toggle);
    if (name) observer.observe(name);
    onCleanup(() => observer.disconnect());
  },
  { flush: 'post' },
);
const pins = useWorkspaceState('session-header-pins', () => 'all-sessions', { keys: 'library,overview' });
const pinnedKeys = computed(() => pins.value.keys.split(',').filter(Boolean));
const visiblePins = computed(() => {
  if (isMobile.value) return [];
  const capacity = Math.max(0, pinCapacity.value - (parentId.value ? 1 : 0));
  return pinnedKeys.value.flatMap((key) => sidebarViews.value.filter((v) => v.key === key)).slice(0, capacity);
});
function togglePin(id: string) {
  if (!sidebarViews.value.some((v) => v.key === id)) return;
  pins.value.keys = (
    pinnedKeys.value.includes(id) ? pinnedKeys.value.filter((k) => k !== id) : [...pinnedKeys.value, id]
  ).join(',');
  pins.flush();
}
const queued = computed(() => chat.deliveries.value);
const pendingQueue = computed(() =>
  chat.pendingMessages.value.filter(
    (message) => message.owner === id.value && message.queued && message.state !== 'failed',
  ),
);
const composerRef = ref<{
  focus: () => void;
  focusSelection: () => void;
  fill: InstanceType<typeof Composer>['fill'];
  reference: (reference: ReplyReference | ReplyReference[], image?: Blob) => Promise<void>;
  mention: (reference: StoredAttachmentReference) => Promise<void>;
  mentionDirectory: (path: string) => void;
  mentionSkill: InstanceType<typeof Composer>['mentionSkill'];
} | null>(null);
// The composer floats over the log's foot, so the pane tells its styles how tall that island is:
// the log keeps its last line clear of it, the fade above it and the jump button stand on its top.
const paneEl = ref<HTMLElement | null>(null);
useComposerHeight(paneEl, isMobile);
onBeforeUnmount(() => {
  if (chat.sessionId.value === openedSession) chat.close();
});
async function mentionDirectory(path: string) {
  const owner = id.value;
  if (isMobile.value) sidebarOpen.value = false;
  await nextTick();
  if (owner === id.value) composerRef.value?.mentionDirectory(path);
}
async function mentionBlobs(files: StoredAttachmentReference[]) {
  const owner = id.value;
  if (isMobile.value) sidebarOpen.value = false;
  await nextTick();
  // Each insertion awaits its caret update before placing the next attachment token.
  for (const reference of files) {
    if (owner !== id.value) return;
    await composerRef.value?.mention(reference);
  }
}

const libraryTarget = shallowRef<LibraryTarget>();
// A mobile file visit can read a different session's Library without navigating the chat.
const visitingLibrary = ref<string>();
const libraryOwner = computed(() => visitingLibrary.value ?? id.value);
let openingFile = 0;
const sidePaneRef = ref<InstanceType<typeof SessionSidePane>>();
async function openQuickFile(file: QuickFileSelection) {
  const owner = id.value;
  if (!owner) return;
  sidebarOpen.value = true;
  await nextTick();
  if (id.value !== owner) return;
  sidePaneRef.value?.openFile({
    owner,
    id: file.id,
    name: file.name || file.id,
    linked: !!file.localPath || !!file.linkedPath,
    linked_path: file.localPath ?? null,
    localPath: file.localPath ?? undefined,
    linkedFolder: file.linkedFolder ?? undefined,
    linkedPath: file.linkedPath ?? undefined,
  });
}
provide(inlineImageKey, (image) => {
  openSidebar('library');
  libraryTarget.value = { request: ++openingFile, target: { owner: id.value, image } };
});
provide(fileMentionKey, async (file, view, source) => {
  const request = ++openingFile;
  const sourceSession = id.value;
  const fileOwner = source === 'library' ? libraryOwner.value : sourceSession;
  const readingAtTap = isMobile.value && !source && !sidebarOpen.value ? logRef.value?.holdSheetReading() : undefined;
  if (file.kind === 'environment') {
    const resolved = resolveEnvironmentMention(file.href, await sessionEnvironment(fileOwner), fileOwner);
    if (!resolved) throw new Error(tr('此会话没有对应的文件变量', 'This session has no matching file variable'));
    file = resolved;
  }
  if (request !== openingFile || sourceSession !== id.value) return;
  const localPath = file.kind === 'local' ? file.path : undefined;
  const blob = file.kind === 'local' ? await openLocalMention(fileOwner, file) : file;
  if (request !== openingFile || sourceSession !== id.value) return;
  if (!isMobile.value && blob.owner !== id.value) await router.push({ name: 'chat', params: { id: blob.owner } });
  if (request !== openingFile || (isMobile.value ? sourceSession : blob.owner) !== id.value) return;
  if (readingAtTap) sheetReading = readingAtTap;
  if ('directory' in blob) {
    openSidebar('library');
    visitingLibrary.value = blob.owner !== id.value ? blob.owner : undefined;
    libraryTarget.value = { request, target: blob, view };
    return;
  }
  sidebarOpen.value = true;
  await nextTick();
  sidePaneRef.value?.openFile(
    {
      owner: blob.owner,
      id: blob.id,
      name: blob.name || blob.id,
      linked: !!localPath,
      linked_path: localPath ?? null,
      localPath,
    },
    {
      request,
      location: { line: blob.line, page: blob.page, time: blob.time },
      view,
    },
  );
});
const replyRevision = ref(0);
const focusedReference = ref<ReplyReference>();
let focusTimer: ReturnType<typeof setTimeout> | undefined;
let locating = 0;
onBeforeUnmount(() => {
  locating++;
  clearTimeout(focusTimer);
});
const replyCache = new Map<string, Promise<ReplyLink[]>>();
const previewCache = new Map<number, string>();
const replyVersions = ref(new Map<string, number>());
let replyHighWater = -1;
let observedReplyInput = false;
const pendingReplySources = new Set<string>();
watch(
  [id, () => chat.snapshot.value?.running, () => chat.entries.value.at(-1)?.seq],
  ([session, running], previous) => {
    if (session !== previous?.[0]) {
      replyHighWater = -1;
      observedReplyInput = false;
      pendingReplySources.clear();
      replyVersions.value.clear();
    }
    for (const entry of chat.entries.value) {
      if (entry.seq <= replyHighWater || entry.kind !== 'user_message') continue;
      observedReplyInput = true;
      const references = entry.payload.metadata?.references;
      if (Array.isArray(references))
        for (const reference of references)
          if (validReference(reference) && reference.session === session) pendingReplySources.add(reference.source);
    }
    replyHighWater = Math.max(replyHighWater, chat.entries.value.at(-1)?.seq ?? -1);
    if (!running) {
      for (const source of pendingReplySources) {
        replyCache.delete(source);
        replyVersions.value.set(source, (replyVersions.value.get(source) ?? 0) + 1);
      }
      // A history jump can hide the new inputs. Preserve correctness when their sources
      // are unavailable; ordinary runs invalidate only the sources actually referenced.
      if (previous?.[1]) {
        if (chat.hasMoreAfter.value || !observedReplyInput) {
          replyCache.clear();
          replyRevision.value++;
        }
      }
      pendingReplySources.clear();
      observedReplyInput = false;
    }
  },
);
watch(id, () => {
  locating++;
  libraryTarget.value = undefined;
  focusedReference.value = undefined;
  clearTimeout(focusTimer);
  replyCache.clear();
  previewCache.clear();
});
provide(replyContextKey, {
  session: id,
  revision: replyRevision,
  version: (source) => (replyVersions.value.get(source) ?? 0) + replyRevision.value,
  focus: focusedReference,
  async add(reference, image) {
    const parts = Array.isArray(reference) ? reference : [reference];
    if (parts.some((part) => part.session !== id.value)) return;
    if (isMobile.value) sidebarOpen.value = false;
    await composerRef.value?.reference(reference, image);
  },
  sideQuestion(text) {
    const state = btwSession(id.value);
    const quote = [state.quote, text.trim()].filter(Boolean).join('\n\n');
    if (quote.length > 16000) {
      toast(tr('引用过长，请缩短选区或移除现有引用。', 'Shorten the selection or remove the current quote.'), {
        tone: 'warning',
      });
      return;
    }
    state.quote = quote;
    openSidebar('side-question');
  },
  async bookmark(target) {
    const session = id.value;
    const blocks = chat.entries.value.find((entry) => entry.seq === target.seq)?.payload.content ?? [];
    const block = target.block == null ? undefined : blocks[target.block];
    const text =
      target.block == null
        ? blocks.map((part) => (part.type === 'text' ? part.text : '')).join('\n')
        : (block?.type === 'text' ? block.text : '').slice(target.start, target.end);
    await addBookmarkPreview(session, target, text);
  },
  async locate(reference) {
    if (reference.session !== id.value) return;
    const request = ++locating,
      session = id.value;
    clearTimeout(focusTimer);
    if (reference.seq !== undefined) {
      if (isMobile.value) sidebarOpen.value = false;
      focusedReference.value = { ...reference };
      const found = await chat.locate(session, reference.seq);
      if (request !== locating || session !== id.value) return;
      if (found) {
        focusTimer = setTimeout(() => {
          if (request === locating) focusedReference.value = undefined;
        }, 4000);
      } else {
        focusedReference.value = undefined;
        toast(tr('原消息已不可用', 'Message is no longer available'), { tone: 'warning' });
      }
      return;
    }
    if (reference.source === 'webpage' && reference.imageId) {
      await openSidebar('library');
      if (request === locating && session === id.value)
        libraryTarget.value = {
          request: ++openingFile,
          target: { owner: session, id: reference.imageId, name: reference.label },
        };
      return;
    }
    if (reference.blob) {
      focusedReference.value = undefined;
      const fileRequest = ++openingFile;
      visitingLibrary.value = undefined;
      sidebarOpen.value = true;
      await nextTick();
      if (request !== locating || session !== id.value || fileRequest !== openingFile) return;
      sidePaneRef.value?.openFile(
        { owner: session, id: reference.blob, name: reference.fileName || reference.label },
        { request: fileRequest, focusReference: reference },
      );
    }
  },
  async links(source, signal) {
    const session = id.value;
    let pending = replyCache.get(source);
    if (!pending) {
      pending = (async () => {
        const result: ReplyLink[] = [];
        let cursor: unknown;
        do {
          const page = await replyLinks(session, source, cursor);
          result.push(...page.items);
          cursor = page.next;
        } while (cursor && session === id.value);
        return result;
      })();
      replyCache.set(source, pending);
      if (replyCache.size > 128) replyCache.delete(replyCache.keys().next().value!);
      pending.catch(() => {
        if (replyCache.get(source) === pending) replyCache.delete(source);
      });
    }
    const result = await pending;
    return signal.aborted || session !== id.value ? [] : result;
  },
  async preview(seq, signal) {
    if (previewCache.has(seq)) return previewCache.get(seq)!;
    const session = id.value;
    const message = await replyMessage(session, seq, { signal });
    const content = message?.payload.content ?? [];
    const text = content
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('\n\n');
    const summary =
      text.trim() || !content.some((b) => b.type === 'image') ? text : tr('（图片回复）', '(Image reply)');
    if (!signal.aborted && session === id.value) {
      previewCache.set(seq, summary);
      if (previewCache.size > 24) previewCache.delete(previewCache.keys().next().value!);
    }
    return summary;
  },
  jump(seq) {
    void chat.locate(id.value, seq).then((ok) => {
      if (!ok) toast(tr('原消息已不可用', 'Message is no longer available'), { tone: 'warning' });
    });
  },
});

const onQueueEdit = (...args: Parameters<InstanceType<typeof Composer>['fill']>) => composerRef.value?.fill(...args);
const { effort, error: effortError } = useResolvedEffort(shownSelection);
const modelOpen = ref(false);
const reasoningOpen = ref(false);
// Keep the original storage scope so existing sidebar preferences survive this expansion.
const sidebarState = useWorkspaceState('library-open', () => id.value, {
  open: false,
  view: 'launcher',
  section: 'overview',
});
const activeSidebarPanel = ref<string>('launcher');
const panelKey = computed<string>(() => activeSidebarPanel.value);
const sidebarOpen = computed({
  get: () => sidebarState.value.open,
  set: (value) => {
    sidebarState.value.open = value;
  },
});
let sheetReading: (() => void) | undefined;
watch(
  [sidebarOpen, isMobile, id],
  ([open, mobile, owner], [wasOpen, , prior]) => {
    if (!open || owner !== prior) visitingLibrary.value = undefined;
    sheetReading = open && mobile && owner === prior && !wasOpen ? logRef.value?.holdSheetReading() : undefined;
  },
  { flush: 'sync' },
);
function dismissSidebar() {
  const restore = sheetReading;
  sidebarOpen.value = false;
  restore?.();
}
const sidebarShortcut = useShortcutHint('toggleRightSidebar');
watch(
  [sidebarOpen, id],
  ([, session], [, previousSession], onCleanup) => {
    if (session !== previousSession) return;
    const button = sidebarToggle.value;
    if (!button || prefersReducedMotion()) return;
    const duration = getComputedStyle(button).getPropertyValue('--dur').trim();
    const milliseconds = parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000);
    const hold = Number.isFinite(milliseconds) ? milliseconds : 240;
    const animation = button.animate(
      [{ opacity: 0 }, { opacity: 0, offset: hold / (hold + 120), easing: 'ease-out' }, { opacity: 1 }],
      {
        duration: hold + 120,
        easing: 'ease-out',
      },
    );
    onCleanup(() => animation.cancel());
  },
  { flush: 'post' },
);
const sidebarRestoring = ref(sidebarOpen.value);
watch([id, sidebarOpen], ([session, open], [previousSession]) => {
  sidebarRestoring.value = session !== previousSession && open;
});
watch(
  [sidebarOpen, activeSidebarPanel],
  ([open, kind]) => {
    if (!open || kind !== 'background') taskPanelOpen.value = false;
  },
  { immediate: true },
);
const libraryRevision = ref(0);
function cycleSidebar(direction: number) {
  if (!sidebarOpen.value) {
    sidebarOpen.value = true;
    return;
  }
  sidePaneRef.value?.cycle(direction);
}
function openingChild(child: string) {
  router.options.history.replace(route.fullPath, {
    subagentVisit: { parent: id.value, child, reading: logRef.value?.captureReading() ?? null },
  });
  if (isMobile.value) sidebarOpen.value = false;
}
function openSidebar(kind: SessionPanel, options?: { taskId?: string; browserUrl?: string }) {
  visitingLibrary.value = undefined;
  if (kind === 'browser' && !hasDeviceBrowser) return;
  if (kind === 'library' && sidebarOpen.value && activeSidebarPanel.value === 'library') libraryRevision.value++;
  sidebarState.value.view = kind;
  sidebarOpen.value = true;
  void nextTick(() => {
    sidePaneRef.value?.openPanel(kind, options);
  });
}

onBeforeUnmount(
  bus.on('elicit.changed', (event) => {
    if (!event.created || event.session !== id.value || (sidebarOpen.value && activeSidebarPanel.value === 'elicit'))
      return;
    toast(tr('已创建意图探索文件', 'Elicit file created'), {
      icon: 'elicit',
      action: {
        label: tr('打开', 'Open'),
        run: () => {
          if (id.value === event.session) openSidebar('elicit');
        },
      },
    });
  }),
);
function openExternalLinkInBrowser(url: string) {
  if (!hasDeviceBrowser) return;
  openSidebar('browser', { browserUrl: url });
}

function onConversationLinkClick(event: MouseEvent) {
  if (
    !hasDeviceBrowser ||
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement);
  if (
    !anchor ||
    anchor.hasAttribute('download') ||
    anchor.hasAttribute('data-file-mention') ||
    !anchor.getAttribute('href')
  )
    return;
  if (!['http:', 'https:'].includes(anchor.protocol) || anchor.origin === location.origin) return;
  event.preventDefault();
  openExternalLinkInBrowser(anchor.href);
}
watch(id, () => {
  modelOpen.value = false;
  reasoningOpen.value = false;
});

function navigateCommand(command: PanelCommand) {
  openSidebar(
    command === 'term'
      ? 'terminal'
      : command === 'task'
        ? 'background'
        : command === 'subagent'
          ? 'subagents'
          : command,
  );
}
watch(
  [id, () => route.query.panel],
  ([session, panel]) => {
    if (session && panel === 'subagents') {
      openSidebar('subagents');
      void router.replace({ query: { ...route.query, panel: undefined } });
    }
  },
  { immediate: true },
);
// Preserve existing links, while all devices now use the same sidebar host.
watch(
  [routeTab, id],
  ([child, session]) => {
    if (!child || !session) return;
    openSidebar(child === 'settings' ? 'settings' : 'overview');
    void router.replace({ name: 'chat', params: { id: session } });
  },
  { immediate: true },
);
</script>

<template>
  <div
    ref="workspace"
    class="chat-workspace"
    @cycle-sidebar="cycleSidebar(($event as CustomEvent<number>).detail)"
    :class="{ 'sidebar-open': sidebarOpen }"
  >
    <Hint
      :text="
        [i18n.t(sidebarOpen ? 'library.collapseSidebar' : 'library.expandSidebar'), sidebarShortcut.label.value]
          .filter(Boolean)
          .join(' · ')
      "
      ><button
        type="button"
        class="btn ghost icon-only"
        ref="sidebarToggle"
        data-sidebar-toggle
        :aria-label="i18n.t(sidebarOpen ? 'library.collapseSidebar' : 'library.expandSidebar')"
        aria-controls="session-sidebar"
        :aria-keyshortcuts="sidebarShortcut.aria.value"
        :aria-expanded="sidebarOpen"
        @click="sidebarOpen = !sidebarOpen"
      >
        <Icon name="panel-right" /></button
    ></Hint>
    <div
      class="chat-workspace-body"
      :class="{
        'sidebar-restoring': sidebarRestoring,
      }"
    >
      <div
        class="chat-main"
        data-workspace-region="chat"
        tabindex="-1"
        :inert="sidebarOpen && !isMobile && workspaceWidth < drawerWorkspaceWidth"
      >
        <div ref="chatbar" v-notification-pull class="chatbar">
          <Hint v-if="isMobile || parentId" :text="backLabel"
            ><button
              type="button"
              class="btn ghost icon-only"
              :key="parentId || 'list'"
              :aria-label="backLabel"
              @click="navigateBack"
              @touchstart.passive="backTouch.start"
              @touchmove.passive="backTouch.move"
              @touchend="backTouch.end"
              @touchcancel="backTouch.cancel"
            >
              <Icon name="arrow-left" /></button
          ></Hint>
          <div ref="chatTitle" class="chat-title">
            <span
              v-if="!snapshot"
              class="chat-skeleton title-skeleton"
              :aria-label="i18n.t('sessions.loading')"
              role="status"
            /><Menu v-else :key="snapshot.id" context :items="titleActions" @select="titleAction">
              <FadeText
                class="name"
                :text="sessionTitle({ ...snapshot, name: sessions.displayName(snapshot) })"
                tabindex="0"
                aria-haspopup="menu"
                :aria-label="tr('会话名称菜单', 'Session title menu')"
              />
            </Menu>
            <template v-if="!isMobile">
              <span v-if="!snapshot" class="chat-skeleton model-skeleton" aria-hidden="true" />
              <ModelEffortChip
                v-else
                :model="currentModelLabel || '—'"
                :effort="effortLabel(effort)"
                :effort-hint="effortError ? describeError(effortError).message : undefined"
                :disabled="!!changingSelection"
                :model-open="modelOpen"
                :effort-open="reasoningOpen"
                @model="modelOpen = true"
                @effort="reasoningOpen = true"
              />
            </template>
          </div>
          <Hint v-for="item in visiblePins" :key="item.key" :text="item.label"
            ><button
              type="button"
              class="btn ghost icon-only task-count-button"
              :aria-label="item.label"
              :data-session-panel="item.key"
              :ref="(element) => rememberPanelButton(item.key, element)"
              :class="{ selected: sidebarOpen && panelKey === item.key }"
              aria-controls="session-sidebar"
              :aria-expanded="sidebarOpen && panelKey === item.key"
              @click="openSidebar(item.key)"
            >
              <Icon :name="item.icon" /><span
                v-if="item.key === 'background' && backgroundTaskCount"
                class="task-count-badge"
                aria-hidden="true"
                >{{ backgroundTaskCount }}</span
              >
            </button></Hint
          >
        </div>
        <div class="chat-pane" ref="paneEl" @click="onConversationLinkClick">
          <SessionCommands
            ref="commandsRef"
            :session-id="id"
            :mobile="isMobile"
            @focus="composerRef?.focus()"
            :skills="snapshot?.id === id ? skillContext(snapshot.descriptor.cwd, snapshot.descriptor.tools) : undefined"
            @skill="composerRef?.mentionSkill($event)"
            @queue="nextTick(() => composerRef?.focusSelection())"
            @navigate="navigateCommand"
            @file="openQuickFile"
            @btw="openSidebar('side-question')"
            @scroll="(direction, message) => logRef?.navigate(direction, message)"
          />
          <ChatLog ref="logRef" :session-id="id" />
          <Composer
            ref="composerRef"
            :drop-zone="paneEl"
            :owner="id"
            :mobile="isMobile"
            :open-settings="() => openSidebar('settings')"
            :settings-disabled="snapshot?.id !== id"
            :disabled="!!changingSelection"
          >
            <template #tools>
              <button
                v-if="isMobile && snapshot?.id === id"
                type="button"
                class="model-chip composer-model"
                aria-haspopup="dialog"
                :aria-expanded="modelOpen"
                :aria-label="`${i18n.t('model.title')}: ${currentModelLabel}`"
                :disabled="!!changingSelection"
                @mousedown.prevent
                @click="modelOpen = true"
              >
                <span>{{ currentModelLabel || i18n.t('model.title') }}</span>
                <Icon name="chevron-down" :size="15" />
              </button>
              <Transition name="queue-dock" appear>
                <div v-if="queued.length || pendingQueue.length" class="queue-dock-slot">
                  <QueueDock :items="queued" :pending="pendingQueue" :refill="onQueueEdit" />
                </div>
              </Transition>
            </template>
          </Composer>
          <SessionListAction v-if="renameTarget" :target="renameTarget" kind="rename" @close="renameTarget = null" />
          <ModelSettings v-if="modelOpen" :session-id="id" @close="modelOpen = false" />
          <ReasoningSettings v-if="reasoningOpen" :session-id="id" @close="reasoningOpen = false" />
        </div>
      </div>
      <SessionSidePane
        v-if="id"
        ref="sidePaneRef"
        :key="`sidepane:${id}`"
        :session="id"
        :library-owner="libraryOwner"
        :pinned-keys="pinnedKeys"
        @toggle-pin="togglePin"
        :open="sidebarOpen"
        :mobile="isMobile"
        :snapshot="snapshot?.id === id ? snapshot : null"
        :entries="chat.entries.value"
        :library-revision="libraryRevision"
        :library-target="libraryTarget"
        :selection-model="currentModelLabel"
        :selection-effort="effortLabel(effort)"
        :selection-busy="!!changingSelection || !shownSelection"
        @close="dismissSidebar"
        @opening-child="openingChild"
        @task-list-active="taskPanelOpen = $event"
        @task-count="backgroundTaskCount = $event"
        @mention="mentionBlobs"
        @mention-directory="mentionDirectory"
        @active-panel-change="activeSidebarPanel = $event"
        @target-handled="
          (request) => {
            if (libraryTarget?.request === request) libraryTarget = undefined;
          }
        "
      />
    </div>
  </div>
</template>

<style scoped>
.chat-workspace {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.chat-title .chat-skeleton {
  flex-shrink: 1;
  min-width: 0;
}
.chat-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.chat-workspace :deep([data-sidebar-toggle]) {
  position: absolute;
  top: calc((var(--h-topbar) - 36px) / 2);
  right: 12px;
  z-index: 22;
}
.chat-workspace:not(.sidebar-open) .chatbar {
  padding-right: 56px;
}
.chat-workspace :deep(.island-sidebar:not(.island-sheet) .island-heading) {
  padding-right: 56px;
}
@media (max-width: 899px) {
  .chat-workspace.sidebar-open :deep([data-sidebar-toggle]) {
    visibility: hidden;
  }
  .chat-workspace .chatbar {
    padding-right: 56px;
  }
}
.chat-workspace-body {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .sidebar-restoring > :deep(.island-sidebar[data-state='open']),
  .sidebar-switched > :deep(.island-sidebar[data-state='open']) {
    animation: none;
  }
  .sidebar-switching > :deep(.island-sidebar) {
    animation: none;
    transition: opacity 100ms ease;
  }
  .sidebar-fading > :deep(.island-sidebar) {
    opacity: 0;
    pointer-events: none;
  }
}
/* Reserve the button's width gradually, so its arrival does not jerk the toolbar. */
.queue-dock-slot {
  display: flex;
  align-items: center;
  flex: none;
  width: 36px;
}
.queue-dock-enter-active,
.queue-dock-leave-active {
  overflow: clip;
  transition:
    width 230ms var(--ease-out),
    opacity 170ms ease,
    transform 230ms var(--ease-out);
}
.queue-dock-enter-from {
  width: 0;
  opacity: 0;
  transform: translateY(5px) scale(0.9);
}
.queue-dock-leave-to {
  width: 0;
  opacity: 0;
}
.queue-dock-leave-active {
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .queue-dock-enter-active,
  .queue-dock-leave-active {
    transition: opacity var(--dur-reduced) var(--ease-out);
  }
  .queue-dock-enter-from,
  .queue-dock-leave-to {
    width: 36px;
    transform: none;
  }
}
.task-count-button {
  position: relative;
}
.task-count-badge {
  position: absolute;
  top: 2px;
  right: 0;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: var(--accent);
  color: var(--bg);
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  pointer-events: none;
}
</style>
