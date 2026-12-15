<script setup lang="ts">
import NotificationBell from '../../ui/components/NotificationBell.vue';
import { vNotificationPull } from '../../ui/notificationPull.ts';
import { ApiError, getConnectionScope } from '../../core/api/client.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import {
  captureMessageDraft,
  pendingUserContent,
  releaseMessageDraft,
  type MessageDraft,
  type PendingMessage,
} from '../../core/state/pendingMessages.ts';
import { randomUuid as requestId } from '../../platform/uuid.ts';
import PendingMessageCard from '../../domain/chat/PendingMessageCard.vue';
import UserEntry from '../../domain/chat/entries/UserEntry.vue';
import { sessionNaming } from '../../core/state/sessionNaming.ts';
import { modelLabel as formatModelLabel } from '../../domain/providers/modelLabel.ts';
import { resolvedEffort, effortLabel } from './reasoningLabels.ts';
import { initialInput, initialSessionName, uploadAttachments, type AttachmentInput } from '../../core/attachments.ts';
import Hint from '../../ui/components/Hint.vue';
import FadeText from '../../ui/components/FadeText.vue';
import { computed, nextTick, onActivated, onDeactivated, onScopeDispose, provide, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { sessions } from '../../core/state/sessionsSlice.ts';
import * as api from '../../core/api/endpoints.ts';
import { i18n } from '../../core/i18n/index.ts';
import { errorText, outcomeUnknown } from '../../core/errors.ts';
import { useSendNotices } from '../../domain/chat/useSendNotices.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { pageActivityKey, usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useModelCatalog } from '../../domain/providers/useModelCatalog.ts';
import { bus } from '../../core/bus.ts';
import { tr } from '../../core/i18n/tr.ts';
import type { ModelSelection } from './useSessionSelection.ts';
import SessionCommands from './SessionCommands.vue';
import { skillContext } from './sessionCommands.ts';
import RecentSessions from './RecentSessions.vue';
import Composer from '../../domain/chat/Composer.vue';
import ModelSettings from './ModelSettings.vue';
import ReasoningSettings from './ReasoningSettings.vue';
import Icon from '../../ui/components/Icon.vue';
import Wordmark from '../../ui/components/Wordmark.vue';
import AppMenu from '../shell/AppMenu.vue';
import StartSessionSettings from './StartSessionSettings.vue';
import type { EffectiveConfig, StartOverrides } from '../../core/api/types.ts';

const route = useRoute(),
  router = useRouter();
const mobile = useIsMobile();
// All sessions opens as a sheet over the home page, which stays laid out beneath it.
const home = computed(() => route.name === 'sessions' || route.name === 'all-sessions');
// The folder the new session goes in, when the list asked for one (`/new?folder=`), and its name.
const folder = computed(() =>
  route.name === 'new-chat' && typeof route.query.folder === 'string' ? route.query.folder : null,
);
const folderName = computed(() => (folder.value ? sessions.folders.value.get(folder.value)?.name : undefined));
const parentActive = usePageActivity(),
  active = ref(true);
const visible = computed(() => parentActive.value && active.value);
provide(pageActivityKey, visible);
onActivated(async () => {
  active.value = true;
  void readDefaultModel();
  await nextTick();
  if (!mobile.value && route.name === 'new-chat') composer.value?.focus();
});
onDeactivated(() => {
  active.value = false;
  modelOpen.value = false;
  reasoningOpen.value = false;
  settingsOpen.value = false;
});
const catalog = useModelCatalog();
const selection = ref<ModelSelection>({ provider: '', model: '' });
const page = ref<HTMLElement>();
const composer = ref<InstanceType<typeof Composer>>();
// The composer may slide over the wordmark in a short viewport. Hide the mark
// only when they would collide, retaining its space and the recent rows below.
watch(
  [page, mobile, visible],
  ([root, phone, shown], _, cleanup) => {
    if (!root || !phone || !shown) return;
    const brand = root.querySelector<HTMLElement>('.start-brand');
    const field = root.querySelector<HTMLElement>('.composer-start');
    if (!brand || !field) return;
    const update = () => {
      const covered =
        document.documentElement.classList.contains('ime-resized') &&
        brand.getBoundingClientRect().bottom + 6 > field.getBoundingClientRect().top;
      brand.classList.toggle('covered', covered);
    };
    const observer = new ResizeObserver(update);
    observer.observe(root);
    observer.observe(field);
    root.addEventListener('scroll', update, { passive: true });
    cleanup(() => {
      observer.disconnect();
      root.removeEventListener('scroll', update);
      brand.classList.remove('covered');
    });
  },
  { flush: 'post' },
);
const modelOpen = ref(false),
  reasoningOpen = ref(false),
  busy = ref(false);

const settingsOpen = ref(false);
const settings = ref<StartOverrides>({});
const hasCustomSettings = computed(() => Object.keys(settings.value).length > 0);
const baseSettings = ref<EffectiveConfig>();
const editableSettings = computed(() => !!baseSettings.value && !preview.value && !busy.value);
async function openSettings() {
  if (!editableSettings.value) return;
  // The Reka menu may restore focus and release its dismiss layer on the next frame.
  await nextTick();
  await new Promise<void>((done) => requestAnimationFrame(() => done()));
  if (visible.value && editableSettings.value) settingsOpen.value = true;
}
function applySettings(value: StartOverrides) {
  settings.value = value;
}

const defaultModel = ref<ModelSelection>();
const defaultReady = ref(false);
// Whether the defaults have been read once: until then the model says nothing,
// rather than a placeholder for a moment. Reading them again on a return keeps what is shown.
const defaultsKnown = ref(false);
const defaultError = ref<unknown>();
const manuallySelected = ref(false);
const cwd = computed(() => settings.value.cwd ?? baseSettings.value?.defaults.cwd ?? '');
let defaultGeneration = 0;
async function readDefaultModel() {
  const generation = ++defaultGeneration;
  defaultReady.value = false;
  defaultError.value = undefined;
  try {
    const config = await api.configEffective();
    if (generation !== defaultGeneration) return;
    baseSettings.value = config;
    defaultModel.value = config.defaults.model
      ? {
          provider: config.defaults.provider,
          model: config.defaults.model,
          reasoning_effort: config.defaults.reasoning?.effort,
        }
      : undefined;
    defaultReady.value = true;
    defaultsKnown.value = true;
  } catch (error) {
    if (generation === defaultGeneration) {
      defaultError.value = error;
      defaultsKnown.value = true;
    }
  }
}
const stopConfiguration = bus.on('configuration.changed', () => {
  void readDefaultModel();
});
onScopeDispose(stopConfiguration);
function selectModel(value: ModelSelection) {
  manuallySelected.value = true;
  selection.value = value;
}
// Groups too: a cached catalog is replaced quietly when the fresh one arrives.
watch(
  [defaultReady, defaultModel, catalog.pending, catalog.groups],
  () => {
    if (!defaultReady.value || manuallySelected.value) return;
    if (defaultModel.value) {
      selection.value = { ...defaultModel.value };
      return;
    }
    if (catalog.pending.value) return;
    const candidates = catalog.groups.value.flatMap((group) =>
      group.models.map((model) => ({ provider: group.provider.id, model: model.id })),
    );
    candidates.sort((a, b) =>
      a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : a.model < b.model ? -1 : a.model > b.model ? 1 : 0,
    );
    selection.value = candidates[0] ?? { provider: '', model: '' };
  },
  { deep: true },
);
watch(
  () => route.name,
  async (name) => {
    if (name === 'new-chat' && !mobile.value && visible.value) {
      await nextTick();
      composer.value?.focus();
    }
  },
);
const effectiveEffort = computed(() => {
  const group = catalog.groups.value.find((item) => item.provider.id === selection.value.provider);
  if (!group || group.loading) return selection.value.reasoning_effort;
  return resolvedEffort(
    selection.value.reasoning_effort,
    group.models.find((item) => item.id === selection.value.model),
    group.provider.reasoning_efforts,
  );
});
const inputModalities = computed(
  () =>
    catalog.groups.value
      .find((group) => group.provider.id === selection.value.provider)
      ?.models.find((model) => model.id === selection.value.model)?.input_modalities,
);
const modelLabel = computed(() => formatModelLabel(selection.value.model));
const preview = ref<PendingMessage>();
const previewContent = computed(() =>
  preview.value ? pendingUserContent(preview.value.owner, preview.value.draft) : [],
);
let creation:
  | {
      request: api.CreateSessionBody;
      customName: boolean;
      text: string;
      attachments: AttachmentInput[];
      route: string;
      scope: string;
      prepared?: Awaited<ReturnType<typeof api.prepareSessionCreate>>;
      uncertain: boolean;
    }
  | undefined;
function clearPreview(edit = false) {
  const message = preview.value;
  if (!message) return;
  if (edit) composer.value?.restoreDraft(message.draft);
  releaseMessageDraft(message.draft);
  preview.value = undefined;
  creation = undefined;
}
async function send(text: string, attachments: AttachmentInput[], draft: MessageDraft) {
  if (creation) return '';
  const { provider, model, reasoning_effort } = selection.value;
  const id = requestId();
  const customName = settings.value.name?.trim() || '';
  const name = customName || initialSessionName(text, attachments);
  creation = {
    request: {
      ...settings.value,
      provider,
      model,
      reasoning_effort: reasoning_effort ?? effectiveEffort.value,
      name,
      folder: folder.value,
    },
    customName: Boolean(customName),
    text,
    attachments,
    route: route.fullPath,
    scope: getConnectionScope(),
    uncertain: false,
  };
  preview.value = { id, owner: 'new-session', queued: false, draft: captureMessageDraft(draft), state: 'waiting' };
  await createPendingSession();
  return id;
}
async function createEmpty() {
  if (creation || busy.value) return;
  const { provider, model, reasoning_effort } = selection.value;
  if (!model || !cwd.value.trim()) return;
  const scope = getConnectionScope();
  const originRoute = route.fullPath;
  busy.value = true;
  try {
    const request: api.CreateSessionBody = {
      ...settings.value,
      provider,
      model,
      reasoning_effort: reasoning_effort ?? effectiveEffort.value,
      name: settings.value.name?.trim() || '',
      folder: folder.value,
    };
    const prepared = await api.prepareSessionCreate(request);
    if (getConnectionScope() !== scope) return;
    const session = await api.submitSessionCreate(prepared);
    if (getConnectionScope() !== scope) return;
    bus.emit('list.changed');
    const remembered = { provider, model, reasoning_effort: request.reasoning_effort };
    void api
      .rememberDefaultModel(remembered)
      .then(() => {
        ++defaultGeneration;
        defaultModel.value = remembered;
      })
      .catch((error) => {
        defaultError.value = error;
      });
    settings.value = {};
    manuallySelected.value = false;
    if (visible.value && route.fullPath === originRoute) {
      try {
        await router.replace('/s/' + session.id);
      } catch (error) {
        defaultError.value = error;
      }
    }
  } finally {
    busy.value = false;
  }
}
async function createPendingSession() {
  const owner = creation;
  const message = preview.value;
  if (!owner || !message || busy.value) return;
  busy.value = true;
  let posted = false;
  preview.value = {
    ...message,
    error: undefined,
    state: !owner.request.first_input && owner.attachments.length ? 'uploading' : 'sending',
  };
  try {
    if (getConnectionScope() !== owner.scope) throw new DOMException('Connection changed', 'AbortError');
    if (!owner.request.first_input) {
      const first = await initialInput(owner.text, owner.attachments, message.id);
      if (getConnectionScope() !== owner.scope) throw new DOMException('Connection changed', 'AbortError');
      await uploadAttachments(message.id, owner.attachments, { upload: api.uploadDraftBlob });
      owner.request.first_input = first;
    }
    if (getConnectionScope() !== owner.scope) throw new DOMException('Connection changed', 'AbortError');
    owner.prepared ??= await api.prepareSessionCreate(owner.request);
    if (getConnectionScope() !== owner.scope) throw new DOMException('Connection changed', 'AbortError');
    preview.value = { ...message, error: undefined, state: 'sending' };
    posted = true;
    await finishSession(owner, message, await api.submitSessionCreate(owner.prepared));
  } catch (error) {
    const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408;
    owner.uncertain ||= posted && (!rejected || (error instanceof ApiError && outcomeUnknown(error.code)));
    if (!owner.uncertain) {
      clearPreview();
      throw error; // Composer still owns the original text, attachments and mode.
    }
    preview.value = {
      ...message,
      state: 'failed',
      error,
      uncertain: owner.uncertain,
      retryable: getConnectionScope() === owner.scope,
    };
  } finally {
    busy.value = false;
  }
}
async function finishSession(
  owner: NonNullable<typeof creation>,
  message: PendingMessage,
  session: { id: string; first_input_entry?: number },
) {
  const id = session.id;
  bus.emit('list.changed');
  if (!owner.customName && session.first_input_entry != null)
    void sessionNaming.generate(id, session.first_input_entry);
  const { provider, model, reasoning_effort } = owner.request;
  const remembered = { provider, model, reasoning_effort };
  void api
    .rememberDefaultModel(remembered)
    .then(() => {
      ++defaultGeneration;
      defaultModel.value = remembered;
    })
    .catch((error) => {
      defaultError.value = error;
    });
  settings.value = {};
  manuallySelected.value = false;
  if (visible.value && route.fullPath === owner.route) {
    if (session.first_input_entry != null) chat.acceptInitialMessage(id, message.draft, session.first_input_entry);
    try {
      await router.replace('/s/' + id);
    } catch (error) {
      defaultError.value = error;
    }
  }
  clearPreview();
}
async function checkPendingSession() {
  const message = preview.value,
    owner = creation;
  if (!message || !owner || busy.value || !message.uncertain || getConnectionScope() !== owner.scope) return;
  busy.value = true;
  try {
    const session = await api.sessionGet(message.id);
    if (creation === owner) await finishSession(owner, message, session);
  } catch (cause) {
    if (creation === owner) preview.value = { ...message, error: cause };
  } finally {
    busy.value = false;
  }
}
const showInlineFailure = useSendNotices(
  () => (visible.value && preview.value?.state === 'failed' ? [preview.value] : []),
  {
    check: checkPendingSession,
    retry: createPendingSession,
    edit: () => clearPreview(true),
  },
);
onScopeDispose(() => {
  if (preview.value) releaseMessageDraft(preview.value.draft);
});
</script>

<template>
  <div
    ref="page"
    class="start-chat"
    tabindex="-1"
    :data-workspace-region="route.name !== 'all-sessions' ? 'chat' : undefined"
    :class="{ 'mobile-home': mobile && home, forming: preview }"
  >
    <SessionCommands
      v-if="route.name !== 'all-sessions'"
      :mobile="mobile"
      :model-selection="preview ? undefined : selection"
      :skills="editableSettings ? skillContext(cwd, { ...baseSettings?.defaults.tools, ...settings.tools }) : undefined"
      @skill="composer?.mentionSkill($event)"
      @select-model="selectModel"
      @focus="composer?.focus()"
      @scroll="(direction) => page?.scrollBy({ top: direction * 96 })"
    />
    <button
      v-if="mobile && !home"
      class="btn ghost icon-only start-back"
      :aria-label="i18n.t('chatbar.back')"
      @click="router.push('/sessions')"
    >
      <Icon name="arrow-left" />
    </button>
    <div v-if="mobile || prefs.sessionListCollapsed.value" v-notification-pull class="home-actions">
      <NotificationBell /><AppMenu v-if="mobile && home" placement="header" />
    </div>
    <section
      v-if="preview && preview.state !== 'failed'"
      class="start-preview"
      :aria-label="tr('新会话', 'New conversation')"
    >
      <header>
        <Icon name="chat" :size="17" /><strong>{{ creation?.request.name }}</strong>
      </header>
      <UserEntry :content="previewContent" />
    </section>
    <div v-show="!preview || preview.state === 'failed'" class="start-surface">
      <div class="start-brand" aria-hidden="true">
        <img class="start-mark" src="/app-icons/mark.svg" alt="" /><Wordmark class="start-wordmark" />
      </div>
      <PendingMessageCard
        v-if="preview?.state === 'failed' && showInlineFailure(preview)"
        :message="preview"
        :busy="busy"
        compact
        @edit="clearPreview(true)"
        @check="checkPendingSession"
        @retry="createPendingSession"
        @remove="clearPreview()"
      />
      <Composer
        ref="composer"
        owner="new-session"
        :mobile="mobile"
        start
        :send-message="send"
        :input-modalities="inputModalities"
        :create-session="hasCustomSettings ? createEmpty : undefined"
        :open-settings="openSettings"
        :settings-disabled="!editableSettings"
        :disabled="!selection.model || !cwd.trim() || !!preview || busy || (!manuallySelected && !defaultReady)"
      >
        <template #tools>
          <div
            class="start-model-controls model-selection"
            :class="{ unread: !manuallySelected && (!defaultsKnown || (!selection.model && catalog.pending.value)) }"
          >
            <Hint :text="i18n.t('model.title')"
              ><button class="model-chip" :aria-expanded="modelOpen" :disabled="busy" @click="modelOpen = true">
                <FadeText :text="modelLabel || i18n.t('model.title')" /></button
            ></Hint>
            <span class="selection-dot" aria-hidden="true">·</span>
            <Hint :text="i18n.t('reasoning.title')"
              ><button
                class="reasoning-chip"
                :aria-expanded="reasoningOpen"
                :disabled="!selection.model || busy"
                @click="reasoningOpen = true"
              >
                <FadeText :text="effortLabel(effectiveEffort).toUpperCase()" /></button
            ></Hint>
          </div>
        </template>
      </Composer>
      <p v-if="folder && folderName" class="start-folder">
        <Icon name="folder" /><span>{{
          tr(`新会话会放在「${folderName}」`, `The new session goes in “${folderName}”`)
        }}</span>
        <Hint :text="tr('放在根目录', 'Put it at the top level')"
          ><button
            type="button"
            class="btn ghost icon-only"
            :aria-label="tr('放在根目录', 'Put it at the top level')"
            :disabled="busy"
            @click="router.replace('/new')"
          >
            <Icon name="x" /></button
        ></Hint>
      </p>
      <p v-if="defaultReady && !cwd.trim()" class="hint" role="status">
        {{ tr('请在新会话设置中选择工作目录。', 'Choose a working directory in the new session settings.') }}
      </p>
      <div v-if="defaultError" class="load-error" role="alert">
        {{ errorText(defaultError) }}
        <button class="btn ghost sm" @click="readDefaultModel">{{ i18n.t('common.retry') }}</button>
      </div>
      <div v-if="catalog.error.value" class="load-error" role="alert">
        {{ errorText(catalog.error.value) }}
        <button class="btn ghost sm" @click="catalog.reload">{{ i18n.t('common.retry') }}</button>
      </div>
      <template v-if="!selection.model">
        <p v-if="catalog.pending.value" class="hint" role="status">{{ i18n.t('new.loadingModels') }}</p>
        <div v-else class="start-empty hint">
          {{ i18n.t('new.noModels') }}
          <RouterLink class="btn ghost sm" to="/settings">{{ i18n.t('nav.settings') }}</RouterLink>
        </div>
      </template>
      <RecentSessions v-if="mobile && home" />
    </div>
    <StartSessionSettings
      v-if="settingsOpen && baseSettings"
      :base="baseSettings"
      :value="settings"
      :mobile="mobile"
      @apply="applySettings"
      @close="settingsOpen = false"
    />
    <ModelSettings v-if="modelOpen" :selection="selection" @select="selectModel" @close="modelOpen = false" />
    <ReasoningSettings
      v-if="reasoningOpen"
      :selection="selection"
      @select="selectModel"
      @close="reasoningOpen = false"
    />
  </div>
</template>

<style scoped>
.start-chat.forming {
  align-items: flex-start;
}
.start-preview {
  width: min(100%, var(--max-content));
  padding-top: 16px;
}
.start-preview > header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
  color: var(--fg-muted);
}
.start-preview > header strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.start-chat {
  height: 100%;
  min-height: 0;
  overflow: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px clamp(24px, 5vw, 80px);
  position: relative;
}
.start-surface {
  width: 100%;
  max-width: 740px;
  margin-block: auto;
  padding-block: 24px 12vh;
}
.start-brand {
  display: flex;
  align-items: center;
  gap: 17px;
  margin-bottom: 28px;
}
.start-mark {
  display: block;
  width: auto;
  height: 52px;
  transform: translateY(-3.5%);
}
.start-wordmark {
  height: 36px;
  color: var(--fg);
}
.start-model-controls {
  display: inline-flex;
  flex: 0 1 auto;
  max-width: 100%;
  align-items: center;
  min-width: 0;
  gap: 3px;
}
.start-model-controls button {
  font-size: 12px;
  min-width: 0;
  white-space: nowrap;
}
.start-model-controls .model-chip {
  flex: 0 1 auto;
  max-width: min(38vw, 320px);
}
.home-actions {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 2px;
}
.home-actions .btn {
  width: 44px;
  height: 44px;
}
.start-back {
  position: absolute;
  top: 8px;
  left: 8px;
}
.start-empty {
  display: flex;
  align-items: center;
  gap: 8px;
}
.start-folder {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 10px 0 0;
  padding-left: 4px;
  color: var(--fg-subtle);
  font-size: 12.5px;
}
.start-folder > .icon {
  width: 15px;
  height: 15px;
  flex: none;
}
.start-folder .btn.icon-only {
  width: 26px;
  height: 26px;
  min-height: 26px;
}
.start-folder .btn.icon-only .icon {
  width: 14px;
  height: 14px;
}
:deep(.composer-start) {
  border: 1px solid var(--line-strong);
  border-radius: 16px;
  background: var(--bg-raised);
  box-shadow: 0 4px 24px #0000000a;
  padding: 12px;
}
:deep(.composer-start:focus-within) {
  border-color: var(--accent);
}
:deep(.composer-start.desktop .composer-input) {
  height: 88px;
  padding-inline: 4px;
  overflow-y: auto;
}
@media (max-width: 899px) {
  .start-chat {
    --start-foot: 16px;
    align-items: flex-start;
    padding: 48px 16px var(--start-foot);
    overflow-anchor: none;
    scrollbar-width: none;
  }
  .start-chat::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }
  .start-brand.covered {
    visibility: hidden;
  }
  /* Only real content may overflow the visible page. */
  .start-surface {
    max-width: var(--mobile-content-width);
    min-height: 100%;
    padding-block: 16px calc(var(--resting-height, 100dvh) * 0.08);
    display: flex;
    flex-direction: column;
    justify-content: safe center;
  }
  .start-surface > * {
    flex-shrink: 0;
  }
  /* Credit the IME height to flex centering, not the scrollable box. A zero-size
     final item with a negative margin keeps the original top gap without adding
     a keyboard-sized blank tail after the last recent conversation. */
  .start-surface::after {
    content: '';
    flex: none;
    margin-top: calc(-1 * var(--ime-reduction, 0px));
  }
  /* A raised composer is still in normal flow. When it is the last item, do
     not expose its empty original slot as more content below the keyboard. */
  :global(html.ime-resized .start-chat .start-surface:has(> .composer-start:last-child)) {
    overflow: clip;
    overflow-clip-margin: 16px;
  }
  :global(html.ime-resized .start-chat .composer-start.mobile) {
    position: sticky;
    /* Sticky insets are measured inside the scroll container's padding. */
    bottom: calc(10px - var(--start-foot));
    z-index: 1;
  }
  .mobile-home {
    --start-foot: 24px;
    align-items: center;
    flex-direction: column;
    justify-content: flex-start;
    padding: 52px 16px var(--start-foot);
  }
  .mobile-home .start-surface {
    flex-shrink: 0;
    margin: auto;
    padding: 0;
  }
  .start-model-controls .model-chip {
    max-width: none;
  }
  .start-model-controls .reasoning-chip {
    flex: 0 1 auto;
    max-width: 96px;
  }
  .start-brand {
    gap: 14px;
    margin-bottom: 24px;
  }
  .start-mark {
    height: 43px;
  }
  .start-wordmark {
    height: 30px;
  }
  .mobile-home .start-brand {
    gap: 12px;
    margin-bottom: 16px;
  }
  .mobile-home .start-mark {
    height: 37px;
  }
  .mobile-home .start-wordmark {
    height: 26px;
  }
  :deep(.composer-start.mobile) {
    padding: 10px;
  }
  :deep(.composer-start.mobile .composer-input) {
    min-height: 72px;
    font-size: 15px;
  }
}
@media (max-height: 500px) {
  :global(html:not(.ime-tall-page) .start-chat .start-surface) {
    padding-block: 8px;
  }
  :global(html:not(.ime-tall-page) .start-chat .start-brand) {
    display: none;
  }
}
</style>
