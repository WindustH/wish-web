<script lang="ts">
import { shallowReactive } from 'vue';
// A route remount must not give the same in-flight draft a second send button.
const submittingDrafts = shallowReactive(new Set<string>());
</script>

<script setup lang="ts">
import { useOpenImage } from '../media/useOpenImage.ts';
import { inject } from 'vue';
import type { InputMode, QueuedAttachment } from '../../core/api/types.ts';
import { replyContextKey } from '../references/context.ts';
import type { ReplyReference } from '../../core/replyReferences.ts';
import { bus } from '../../core/bus.ts';
import { interruptReply } from './interruptReply.ts';
import { historyPage, blobUrl, supportsAutomaticMedia } from '../../core/api/endpoints.ts';
import { cfg } from '../../core/config.ts';
import { getConnectionScope } from '../../core/api/client.ts';
import {
  createPromptHistory,
  sessionPrompts,
  type HistoricalPrompt,
  type HistoricalAttachment,
} from './promptHistory.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
const errorDetail = (error: unknown) => describeError(error).message;
import { attachmentPreview, previewAttachment } from '../../ui/attachmentPreview.ts';
import { attachmentDigest } from '../../core/attachmentDigest.ts';
import { expandPastedText } from '../../core/pastedText.ts';
import InlineMessageEditor from './InlineMessageEditor.vue';
import { attachmentsForMessage } from '../../core/attachmentPlaceholders.ts';
import {
  attachmentDraftsFor,
  attachmentLimits,
  type PickedAttachment,
  type StoredAttachmentReference,
  type AttachmentInput,
} from '../../core/attachments.ts';
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { i18n } from '../../core/i18n/index.ts';
import { chat } from '../../core/state/chatSlice.ts';
import type { MessageDraft } from '../../core/state/pendingMessages.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import ComposerFileDrop from './ComposerFileDrop.vue';
import { transferAttachment, useComposerAttachments, type Attachment } from './useComposerAttachments.ts';
import { tr } from '../../core/i18n/tr.ts';
import { expandSkillPaths, skillReference, type SkillMention } from '../../core/skillMentions.ts';
import { isSendKey } from '../../ui/sendKey.ts';
import Modal from '../../ui/components/Modal.vue';
import { isAndroidApp, isIosDevice } from '../../platform/native.ts';
import CameraCapture from './CameraCapture.vue';
import VoiceRecorder from './VoiceRecorder.vue';
import { canRecordVoice } from './voiceRecording.ts';
import ComposerSendButtons from './ComposerSendButtons.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import { useSendNotices } from './useSendNotices.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import PendingMessageCard from './PendingMessageCard.vue';
import { useAutoGrow } from './useAutoGrow.ts';
import './composerIsland.css';

const props = defineProps<{
  /** Whose drafts these are: the open session's id or the start page's own key. */
  owner: string;
  mobile: boolean;
  dropZone?: HTMLElement | null;
  openSettings?: () => void;
  settingsDisabled?: boolean;
  inputModalities?: string[] | null;
  /** Give the start page a larger writing area. */
  start?: boolean;
  disabled?: boolean;
  /** Where the message goes when starting a new session. */
  sendMessage?: (text: string, attachments: AttachmentInput[], draft: MessageDraft) => Promise<string> | string;
  /** Creates a new session directly without a first message when custom start settings are applied. */
  createSession?: () => Promise<void> | void;
}>();

// A landscape iPad uses desktop layout (and often a Mac user agent), but
// capture still belongs to the device picker, not the desktop viewfinder.
const mobileDevice = computed(
  () => props.mobile || isIosDevice() || isAndroidApp() || /Android/i.test(navigator.userAgent),
);
const recordingHelp = ref(false);
const windowSecure = window.isSecureContext;
const menuItems = computed<MenuItem[]>(() => [
  { key: 'image', icon: 'image', label: i18n.t('chat.image') },
  { key: 'file', icon: 'paperclip', label: i18n.t('chat.attachment') },
  ...(canRecordVoice() || mobileDevice.value
    ? [{ key: 'record', icon: 'audio', label: tr('录音', 'Record audio'), disabled: !canCapture.value }]
    : []),
  ...(mobileDevice.value
    ? [
        { key: 'camera', icon: 'camera', label: tr('拍照', 'Take photo'), disabled: !canCapture.value },
        { key: 'video', icon: 'video', label: tr('录像', 'Record video'), disabled: !canCapture.value },
      ]
    : typeof navigator.mediaDevices?.getUserMedia === 'function'
      ? [{ key: 'camera', icon: 'camera', label: tr('相机', 'Camera'), disabled: !canCapture.value }]
      : []),
  ...(props.openSettings
    ? [{ key: 'settings', icon: 'tune', label: i18n.t('nav.settings'), disabled: props.settingsDisabled }]
    : []),
]);
function chooseAction(key: string) {
  if (key === 'settings') {
    if (!props.settingsDisabled) props.openSettings?.();
  } else if (key === 'record') {
    if (voiceAvailable.value) void voice.value?.start();
    else if (canCapture.value) recordingHelp.value = true;
  } else if (key === 'camera' && !mobileDevice.value) {
    if (canCapture.value) cameraOpen.value = true;
  } else if (key === 'image' || key === 'file' || key === 'audio' || key === 'camera' || key === 'video') {
    // Start the picker in the activation event, retaining the editor's last caret.
    const insertion = ta.value?.createInsertion(key === 'camera' || key === 'video' ? 'after' : 'replace');
    void attach(key, (token) => insertion?.insert(token)).finally(() => insertion?.dispose());
  }
}

// Writing to the open session: the composer follows its run, can stop it and ask it aside.
const live = computed(() => !props.sendMessage);
const deliveryMode = computed(() => (live.value ? chat.draftInputMode(props.owner) : 'steer'));
function clearDeliveryMode() {
  chat.setDraftInputMode(props.owner, 'steer');
  ta.value?.focusSelection();
}
const failedDrafts = computed(() =>
  live.value
    ? chat.pendingMessages.value.filter((message) => message.owner === props.owner && message.state === 'failed')
    : [],
);
const activePage = usePageActivity();
const showInlineFailure = useSendNotices(() => (activePage.value ? failedDrafts.value : []), {
  retry: chat.retryPendingMessage,
  check: chat.checkPendingMessage,
  edit: restorePending,
});
const inlineFailures = computed(() => failedDrafts.value.filter(showInlineFailure));
const submissionKey = computed(() => JSON.stringify([getConnectionScope(), props.owner]));
const sending = computed(() => submittingDrafts.has(submissionKey.value));
const stream = computed(() => (live.value ? chat.stream.value : null));
const caps = computed(() => (live.value ? chat.capabilities.value : null));
const sendOnEnter = computed(() => prefs.sendOnEnter.value);

const composerEl = ref<HTMLElement | null>(null);
const ta = ref<InstanceType<typeof InlineMessageEditor> | null>(null);
// The mode belongs to the draft, not its editable text. Reserve its measured width on
// the first line only, and let it scroll out with that line in a long draft.
const deliveryChip = ref<HTMLElement | null>(null);
const deliveryWidth = ref(0);
watch(
  [deliveryChip, () => ta.value?.el],
  ([chip, editor], _, cleanup) => {
    if (!chip || !editor) {
      deliveryWidth.value = 0;
      return;
    }
    const measure = () => (deliveryWidth.value = chip.offsetWidth);
    const follow = () => (chip.style.translate = `0 ${-editor.scrollTop}px`);
    measure();
    follow();
    const observer = new ResizeObserver(measure);
    observer.observe(chip);
    editor.addEventListener('scroll', follow, { passive: true });
    cleanup(() => {
      observer.disconnect();
      editor.removeEventListener('scroll', follow);
    });
  },
  { flush: 'post' },
);
function focusComposerBlank(event: MouseEvent) {
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    target.matches('.composer, .composer-editor, .composer-field, .composer-footer, .composer-actions')
  ) {
    ta.value?.focus();
  }
}

function fill(v: string, attachmentsToFill?: QueuedAttachment[], mode: InputMode = 'steer') {
  if (live.value) chat.setDraftInputMode(props.owner, mode);
  resetPromptHistory();
  void restoreQueued(v, attachmentsToFill ?? []);
  void nextTick(() => ta.value?.focus());
}

// Older messages and queue entries may store attachments outside the authored text.
function restoreQueued(value: string, items: QueuedAttachment[]) {
  const inline = items.map((item) => {
    const placeholder =
      item.placeholder ||
      (item.reply ? `<reply-${item.reply.id}>` : `<${item.kind}-${item.blob_id.split('/').at(-1)}>`);
    if (!value.includes(placeholder)) value += placeholder;
    return { ...item, placeholder };
  });
  setTextOwned(value);
  return refillAttachments(inline);
}

// These references are editable draft text, not attachments. Preserve the
// current selection, attachment tokens and undo history.
function insertMention(text: string) {
  const editor = ta.value;
  if (!editor) return;
  const insertion = editor.createInsertion();
  insertion.insert(text);
  insertion.dispose();
  editor.focusSelection();
}
function mentionDirectory(path: string) {
  insertMention(`@${/[\s"\\]/.test(path) ? JSON.stringify(path) : path} `);
}
function mentionSkill(skill: SkillMention) {
  insertMention(skillReference(skill));
}
async function mention(reference: StoredAttachmentReference) {
  if (reference.owner !== props.owner) return;
  await nextTick();
  const insertion = ta.value?.createInsertion();
  try {
    await referenceAttachment(reference, (token) => insertion?.insert(token));
    if (reference.owner === props.owner) await nextTick(() => ta.value?.focus());
  } finally {
    insertion?.dispose();
  }
}
const replies = inject(replyContextKey, undefined);
async function reference(input: ReplyReference | ReplyReference[], image?: Blob) {
  const parts = Array.isArray(input) ? input : [input];
  if (!parts.length || parts.some((part) => part.session !== props.owner) || !live.value) return;
  if (
    attachments.value.filter((a) => a.reply).length + parts.length > 8 ||
    parts.some((part) => part.text.length > 16000)
  ) {
    toast(tr('引用过多或选区过长，请缩小范围', 'Too many quotes or selection too long'), { tone: 'warning' });
    return;
  }
  const owner = props.owner;
  if (
    image &&
    (image.size > limits.value.imageBytes ||
      attachments.value.filter((a) => a.kind === 'image').length >= limits.value.imageCount)
  ) {
    toast(tr('选区图片超过附件限制', 'Selected image exceeds attachment limits'), { tone: 'warning' });
    return;
  }
  const bytes = image ? await image.arrayBuffer() : new ArrayBuffer(0);
  if (owner !== props.owner || !live.value) return;
  const imageId = image ? await attachmentDigest(bytes) : undefined;
  if (owner !== props.owner || !live.value) return;
  if (image && attachments.value.filter((a) => a.kind === 'image').length >= limits.value.imageCount) {
    toast(tr('选区图片超过附件限制', 'Selected image exceeds attachment limits'), { tone: 'warning' });
    return;
  }
  // One selection is one editor operation: validate every part before adding
  // any tokens, keep source order and let a single Undo remove them all.
  const tokens = parts.map((part) => {
    const placeholder = `<reply-${part.id}>`;
    attachments.value.push({
      reply: imageId ? { ...part, imageId } : part,
      kind: image ? 'image' : 'file',
      name: part.label,
      mime: image?.type ?? 'text/plain',
      bytes,
      localUrl: image ? URL.createObjectURL(image) : '',
      placeholder,
    });
    return placeholder;
  });
  saveAttachmentDrafts(owner, attachments.value);
  await nextTick();
  if (owner !== props.owner || !live.value) return;
  const insertion = ta.value?.createInsertion();
  insertion?.insert(tokens.join(''));
  insertion?.dispose();
  ta.value?.focus();
}
function restoreDraft(draft: MessageDraft) {
  if (live.value && draft.mode) chat.setDraftInputMode(props.owner, draft.mode);
  const textToRestore = [draft.text, text.value].filter(Boolean).join('\n\n');
  const known = new Set(attachments.value.map((item) => item.placeholder).filter(Boolean));
  replaceAttachments([
    ...attachments.value,
    ...draft.attachments.filter((item) => !item.placeholder || !known.has(item.placeholder)),
  ]);
  resetPromptHistory();
  setTextOwned(textToRestore);
  void nextTick(() => ta.value?.focus());
}
function restorePending(id: string) {
  const draft = chat.discardPendingMessage(id);
  if (draft) restoreDraft(draft);
}
defineExpose({
  focus: () => ta.value?.focus(),
  focusSelection: () => ta.value?.focusSelection(),
  fill,
  mention,
  mentionDirectory,
  mentionSkill,
  reference,
  restoreDraft,
});

const capsFailed = computed(() => caps.value?.status === 'error');
const capsData = computed(() => (caps.value?.status === 'ok' ? caps.value.data : null));
const limits = computed(() => attachmentLimits(capsData.value));

// Attachments management
const {
  attachments,
  readingAttachments,
  attachmentsOwnerId,
  attachmentAccepted,
  attach,
  readAttachments,
  onPaste,
  restoreDraftFiles,
  refillAttachments,
  referenceAttachment,
  replaceAttachments,
  syncAttachmentTags,
  clearAttachmentUndo,
  revokeAll,
  saveAttachmentDrafts,
} = useComposerAttachments(
  computed(() => props.owner),
  limits,
);

const text = ref(chat.getDraft(props.owner));
void restoreDraftFiles(text.value);
type PromptDraft = { text: string; attachments: AttachmentInput[] } | HistoricalPrompt;
type PromptHistoryState = {
  navigation: ReturnType<typeof createPromptHistory<PromptDraft>>;
  before?: number;
  hasMore: boolean;
};
const promptHistories = new Map<string, PromptHistoryState>();
function historyFor(owner: string) {
  let state = promptHistories.get(owner);
  if (!state) {
    state = { navigation: createPromptHistory<PromptDraft>(), hasMore: true };
    promptHistories.set(owner, state);
  }
  promptHistories.delete(owner);
  promptHistories.set(owner, state);
  while (promptHistories.size > 32) promptHistories.delete(promptHistories.keys().next().value!);
  return state;
}
let historyState = historyFor(props.owner);
let promptHistory = historyState.navigation;
const historyLoading = ref(false);
let historyRequest = new AbortController();
function cancelHistoryRequest() {
  historyRequest.abort();
  historyRequest = new AbortController();
  historyLoading.value = false;
}
function resetPromptHistory() {
  cancelHistoryRequest();
  historyState.before = undefined;
  historyState.hasMore = true;
  promptHistory.reset();
}
function switchPromptHistory(owner: string) {
  cancelHistoryRequest();
  historyState = historyFor(owner);
  promptHistory = historyState.navigation;
}
onBeforeUnmount(() => historyRequest.abort());
const editorText = text;

function setTextOwned(v: string) {
  text.value = v;
  chat.setDraft(v, attachmentsOwnerId.value);
}
function onEditorInput(value: string) {
  if (historyLoading.value) resetPromptHistory();
  syncAttachmentTags(text.value, value);
  setTextOwned(value);
}
function onFileDrop(files: File[]) {
  const editor = ta.value;
  if (!editor) return;
  editor.focusSelection();
  const insertion = editor.createInsertion('after');
  void readAttachments(files.map(transferAttachment), insertion.insert).finally(insertion.dispose);
}
function onEditorPaste(event: ClipboardEvent) {
  const insertion = ta.value?.createInsertion();
  void onPaste(event, (token) => insertion?.insert(token)).finally(() => insertion?.dispose());
}
const textEdits = new Map<Attachment, AbortController>();
const pendingTextEdits = new Set<Promise<void>>();
onBeforeUnmount(() => {
  for (const request of textEdits.values()) request.abort();
});
const openImage = useOpenImage();
function openAttachmentPreview(token: string, anchor: HTMLElement) {
  const item = attachments.value.find((a) => a.placeholder === token);
  if (!item || item.restoring) return;
  if (item.unavailable)
    return toast(tr('附件不可用，请移除或重新添加', 'Unavailable; remove or attach again'), { tone: 'warning' });
  if (item.reply) return replies?.locate(item.reply);
  const owner = attachmentsOwnerId.value;
  if (item.kind === 'image') {
    const url = item.stored ? blobUrl(`${item.stored.owner}/${item.stored.id}`) : item.localUrl || '';
    const bytes = !item.stored && item.bytes.byteLength ? new Blob([item.bytes], { type: item.mime }) : undefined;
    return openImage(url, item.name, bytes);
  }
  previewAttachment(
    {
      ...item,
      audioReference:
        item.stored && item.mime.startsWith('audio/') ? `${item.stored.owner}/${item.stored.id}` : undefined,
      ...(item.stored && !item.bytes.byteLength
        ? { bytes: undefined, url: blobUrl(`${item.stored.owner}/${item.stored.id}`) }
        : {}),
      ...(item.previewBlob ? { bytes: undefined, url: item.localUrl } : {}),
      editText: item.pastedText
        ? (value: string) => {
            if (owner !== attachmentsOwnerId.value || !attachments.value.includes(item)) return;
            textEdits.get(item)?.abort();
            const request = new AbortController();
            textEdits.set(item, request);
            const edit = (async () => {
              const previous = item.placeholder!;
              const bytes = new TextEncoder().encode(value).buffer;
              const token = `<paste-${await attachmentDigest(bytes, request.signal)}>`;
              if (owner !== attachmentsOwnerId.value || !attachments.value.includes(item)) return;
              item.bytes = bytes;
              delete item.stored;
              item.placeholder = token;
              setTextOwned(text.value.split(previous).join(token));
              saveAttachmentDrafts(owner, attachments.value);
              // Editing changes the digest and replaces the inline anchor.
              await nextTick();
              if (attachmentPreview.value?.anchor === anchor) {
                anchor = composerEl.value?.querySelector<HTMLElement>(`[data-attachment-token="${token}"]`) ?? anchor;
                attachmentPreview.value.anchor = anchor;
                attachmentPreview.value.bytes = bytes;
              }
            })().catch((error) => {
              if (!request.signal.aborted) toast(errorDetail(error), { tone: 'error' });
            });
            pendingTextEdits.add(edit);
            void edit.finally(() => {
              pendingTextEdits.delete(edit);
              if (textEdits.get(item) === request) textEdits.delete(item);
            });
            return edit;
          }
        : undefined,
    },
    anchor,
  );
}
watch(
  [() => props.owner, getConnectionScope],
  ([id, scope], [previous, oldScope]) => {
    if (previous !== id || scope !== oldScope) for (const request of textEdits.values()) request.abort();
    // The drafts previously typed belong to the owner being left: land them before reading the next.
    if (scope !== oldScope) {
      chat.flushDrafts();
      promptHistories.clear();
    } else if (previous && previous !== id) chat.flushDrafts(previous);
    text.value = chat.getDraft(id);
    void restoreDraftFiles(text.value);
    switchPromptHistory(id);
  },
  { flush: 'sync' },
);

const running = computed(() => Boolean(stream.value?.active));
const canSend = computed(
  () =>
    (text.value.trim().length > 0 || attachments.value.length > 0) &&
    !attachments.value.some((item) => item.unavailable || item.restoring) &&
    !sending.value &&
    !readingAttachments.value &&
    !historyLoading.value &&
    !props.disabled,
);
const canCreate = computed(
  () =>
    Boolean(props.createSession) &&
    text.value.trim().length === 0 &&
    attachments.value.length === 0 &&
    !sending.value &&
    !readingAttachments.value &&
    !historyLoading.value &&
    !props.disabled,
);
const queueable = computed(() => running.value && (text.value.trim().length > 0 || attachments.value.length > 0));

const voice = ref<InstanceType<typeof VoiceRecorder>>();
const cameraOpen = ref(false);
const canCapture = computed(
  () => activePage.value && !sending.value && !props.disabled && !readingAttachments.value && !historyLoading.value,
);
const voiceAvailable = computed(() => canCapture.value && canRecordVoice());
const showVoice = computed(
  () => voiceAvailable.value && !running.value && !canCreate.value && !text.value.trim() && !attachments.value.length,
);
watch(
  [submissionKey, canCapture],
  () => {
    cameraOpen.value = false;
    recordingHelp.value = false;
  },
  { flush: 'sync' },
);
async function captured(file: PickedAttachment) {
  cameraOpen.value = false;
  if (!canCapture.value) return;
  const insertion = ta.value?.createInsertion('after');
  try {
    await readAttachments([file], (token) => insertion?.insert(token));
  } finally {
    insertion?.dispose();
  }
}
async function recorded(bytes: ArrayBuffer, direct: boolean) {
  const name = `${tr('语音', 'Voice')}-${new Date().toTimeString().slice(0, 8).replace(/:/g, '-')}.wav`;
  const file = { name, kind: 'file', mime: 'audio/wav', size: bytes.byteLength } as const;
  if (!direct) return captured({ ...file, read: async () => bytes });
  if (!showVoice.value || !attachmentAccepted(file)) return;
  // Hold-to-send uses the same wire token and media negotiation as a reviewed
  // clip, but never inserts it into the editor, its undo stack or draft storage.
  const source = voice.value;
  const placeholder = `<file-${await attachmentDigest(bytes)}>`;
  if (source && source === voice.value && showVoice.value) await submit({ ...file, bytes, placeholder, localUrl: '' });
}

// The field grows with its text; the start page's larger one on a desktop keeps its height.
useAutoGrow(() => ta.value?.el, [editorText, deliveryWidth, () => props.mobile], {
  mobile: () => props.mobile,
  fixed: () => props.start && !props.mobile,
});

function mediaMode(item: AttachmentInput) {
  if (item.kind !== 'file' || item.reply || item.pastedText) return;
  const name = item.name || '';
  if (item.mime === 'application/pdf' || /\.pdf$/i.test(name)) return 'document';
  if (item.mime.startsWith('audio/') || /\.(wav|mp3|ogg|flac|m4a|aac|opus)$/i.test(name)) return 'audio';
  if (item.mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(name)) return 'video';
}

async function submit(clip?: Attachment) {
  const ready = () => !voice.value?.active && !cameraOpen.value && (clip ? showVoice.value : canSend.value);
  if (!ready()) return;
  const owner = props.owner;
  while (pendingTextEdits.size) {
    await Promise.all([...pendingTextEdits]);
    if (owner !== props.owner || !ready()) return;
  }
  const payload = clip?.placeholder ?? text.value;
  const submittedAttachments = clip ? [clip] : [...attachments.value];
  const chosen = attachmentsForMessage(payload, submittedAttachments);
  if (
    [...payload.matchAll(/<reply-[a-f0-9]{64}>/g)].some(
      (match) => !chosen.some((a) => a.reply && a.placeholder === match[0]),
    )
  ) {
    toast(
      tr(
        '引用草稿已不可用，请移除标签后重新引用',
        'Quote draft unavailable; remove the token and quote the source again',
      ),
    );
    return;
  }
  const references = chosen.filter((a) => a.reply).map((a) => a.reply!);
  const outgoing = chosen.filter((a) => !a.reply || a.kind === 'image');
  const unique = outgoing.filter(
    (item, index, items) =>
      !item.placeholder || items.findIndex((other) => other.placeholder === item.placeholder) === index,
  );
  const sent = expandPastedText(expandSkillPaths(payload), unique);
  const mode = deliveryMode.value;
  const scope = getConnectionScope();
  const key = submissionKey.value;
  submittingDrafts.add(key);
  try {
    if (sent.attachments.some(mediaMode)) {
      // Decide at send time, not when the draft was recorded or restored. Only
      // negotiate the optional field with servers that understand it.
      const automatic = await supportsAutomaticMedia();
      if (getConnectionScope() !== scope || props.owner !== owner) return;
      if (!automatic && live.value && !capsData.value?.input_modalities) await chat.reloadCapabilities();
      if (getConnectionScope() !== scope || props.owner !== owner) return;
      const modes = live.value ? capsData.value?.input_modalities : props.inputModalities;
      sent.attachments = sent.attachments.map((item) => {
        const mode = mediaMode(item);
        if (!mode) return item;
        return { ...item, autoPerceive: automatic, perceive: !automatic && !!modes?.includes(mode) };
      });
    }
    const receipt = props.sendMessage
      ? await props.sendMessage(sent.text, sent.attachments, { text: payload, attachments: chosen })
      : await chat.submitDraft(
          owner,
          sent.text,
          sent.attachments,
          { text: payload, attachments: chosen, mode },
          references.length ? references : undefined,
        );
    if (!receipt || getConnectionScope() !== scope) return;
    if (clip) {
      if (mode === 'queue') chat.setDraftInputMode(owner, 'steer');
      return;
    }
    const remainingText = chat.getDraft(owner);
    const changed = remainingText !== payload;
    const consumed = (a: Attachment) =>
      submittedAttachments.includes(a) && !(changed && a.placeholder && remainingText.includes(a.placeholder));
    if (mode === 'queue' && !changed) chat.setDraftInputMode(owner, 'steer');
    if (!changed) chat.setDraft('', owner);
    saveAttachmentDrafts(
      owner,
      attachmentDraftsFor<Attachment>(owner).filter((i) => !consumed(i)),
    );
    if (attachmentsOwnerId.value === owner) {
      resetPromptHistory();
      clearAttachmentUndo();
    }
    revokeAll(submittedAttachments.filter(consumed));
  } catch (e: any) {
    if (getConnectionScope() !== scope) return;
    // Only a definite rejection returns ownership to the editor. An uncertain
    // delivery already has a retryable outbox entry and must not be duplicated.
    if (clip) {
      clip.localUrl = URL.createObjectURL(new Blob([clip.bytes], { type: clip.mime }));
      saveAttachmentDrafts(owner, [...attachmentDraftsFor<Attachment>(owner), clip]);
      chat.setDraft(chat.getDraft(owner) + payload, owner);
    }
    toast(tr('发送失败，草稿已保留', 'Send failed — draft kept'), { tone: 'error', detail: errorDetail(e) });
  } finally {
    submittingDrafts.delete(key);
  }
}

// Remounted editors follow the same submission. Switching owners can also
// turn `sending` off, but the new owner's files may still be loading from disk.
watch([sending, submissionKey], ([pending, key], [wasPending, previous]) => {
  if (wasPending && !pending && key === previous) {
    text.value = chat.getDraft(props.owner);
    attachments.value = attachmentDraftsFor<Attachment>(props.owner);
  }
});

async function createEmptySession() {
  if (sending.value || !canCreate.value || !props.createSession) return;
  const scope = getConnectionScope();
  const key = submissionKey.value;
  submittingDrafts.add(key);
  try {
    await props.createSession();
  } catch (e: any) {
    if (getConnectionScope() === scope)
      toast(tr('创建会话失败', 'Failed to create session'), { tone: 'error', detail: errorDetail(e) });
  } finally {
    submittingDrafts.delete(key);
  }
}

// Do not carry consent across a session switch, run completion, or server change.
const stopKey = computed(() => {
  if (!live.value || !activePage.value || sending.value || !running.value || props.owner !== chat.sessionId.value)
    return;
  const session = chat.snapshot.value;
  return JSON.stringify([submissionKey.value, session?.running_since, session?.last_run?.sequence]);
});
const stopTarget = ref<string>();
watch(
  stopKey,
  () => {
    stopTarget.value = undefined;
  },
  { flush: 'sync' },
);
function onStop() {
  if (!stopKey.value) return;
  if (mobileDevice.value) stopTarget.value = stopKey.value;
  else void interruptReply(props.owner);
}
function confirmStop() {
  if (!stopTarget.value || stopKey.value !== stopTarget.value) return;
  stopTarget.value = undefined;
  void interruptReply(props.owner);
}
onBeforeUnmount(
  bus.on('chat.stop-request', (session) => {
    if (session === props.owner) onStop();
  }),
);

// Drafts are written a moment after typing stops; landing them on the way out keeps the last
// keystrokes, and an emptied field (a sent message) is already written at once by the writer.
const flushDrafts = () => chat.flushDrafts();
onMounted(() => {
  window.addEventListener('beforeunload', flushDrafts);
  window.addEventListener('pagehide', flushDrafts); // a phone may hide the page, never unload it
});
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', flushDrafts);
  window.removeEventListener('pagehide', flushDrafts);
  flushDrafts();
});

async function browsePromptHistory(direction: -1 | 1) {
  const owner = props.owner;
  const signal = historyRequest.signal;
  const current = { text: text.value, attachments: attachments.value.map((item) => ({ ...item })) };
  historyLoading.value = true;
  try {
    let older: HistoricalPrompt[] = [];
    if (!promptHistory.active) {
      historyState.before = undefined;
      historyState.hasMore = true;
    }
    if (direction === -1 && (!promptHistory.active || promptHistory.atOldest)) {
      while (historyState.hasMore && !older.length) {
        const page = await historyPage(
          owner,
          { before: historyState.before, limit: cfg.history.pageSize, order: 'desc' },
          { signal },
        );
        if (signal.aborted) return;
        const nextBefore = Math.min(...page.items.map((entry) => entry.seq));
        if (page.has_more && (!page.items.length || (historyState.before != null && nextBefore >= historyState.before)))
          throw new Error('History pagination did not advance');
        historyState.before = nextBefore;
        historyState.hasMore = page.has_more;
        older = sessionPrompts(
          [...page.items].sort((a, b) => a.seq - b.seq),
          owner,
        );
      }
      if (promptHistory.active) promptHistory.prepend(older);
    }
    const prompt = promptHistory.move(direction, current, () => older);
    if (prompt === undefined) return;
    if (attachmentPreview.value?.anchor && composerEl.value?.contains(attachmentPreview.value.anchor))
      attachmentPreview.value = null;
    if (prompt.attachments.every((item): item is HistoricalAttachment => 'blob_id' in item))
      await restoreQueued(prompt.text, prompt.attachments);
    else {
      setTextOwned(prompt.text);
      replaceAttachments(prompt.attachments as AttachmentInput[]);
    }
    await nextTick();
    if (!signal.aborted && owner === props.owner) ta.value?.moveCaretToEnd();
  } catch (error) {
    if (!signal.aborted) toast(errorDetail(error), { tone: 'error' });
  } finally {
    if (!signal.aborted) historyLoading.value = false;
  }
}
function onKeydown(e: KeyboardEvent) {
  if (
    !e.defaultPrevented &&
    !e.isComposing &&
    e.keyCode !== 229 &&
    !e.altKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    live.value &&
    !props.start &&
    !props.disabled &&
    !sending.value &&
    !historyLoading.value &&
    !readingAttachments.value &&
    chat.sessionId.value === props.owner &&
    (e.key === 'ArrowUp' || e.key === 'ArrowDown')
  ) {
    const direction = e.key === 'ArrowUp' ? -1 : 1;
    if (ta.value?.atHistoryBoundary(direction)) {
      e.preventDefault();
      void browsePromptHistory(direction);
      return;
    }
  }
  if (props.mobile || !isSendKey(e, sendOnEnter.value) || sending.value) return;
  e.preventDefault();
  submit();
}
</script>

<template>
  <div
    ref="composerEl"
    class="composer"
    @click="focusComposerBlank"
    :class="[
      mobile ? 'mobile' : 'desktop',
      { 'composer-start': start, 'composer-empty': !editorText && !attachments.length },
    ]"
  >
    <ComposerFileDrop
      v-if="activePage"
      :target="disabled || sending || historyLoading ? null : (dropZone ?? composerEl)"
      @files="onFileDrop"
    />
    <div v-if="inlineFailures.length" class="composer-recovery" :aria-label="tr('待处理草稿', 'Drafts to review')">
      <PendingMessageCard
        v-for="message in inlineFailures"
        :key="message.id"
        :message="message"
        compact
        @edit="restorePending"
        @retry="chat.retryPendingMessage"
        @remove="chat.discardPendingMessage"
        @check="chat.checkPendingMessage"
      />
    </div>
    <div v-if="capsFailed" class="caps-error">
      <span>{{ i18n.t('chat.capError') }}</span>
      <button class="btn ghost sm" @click="() => chat.reloadCapabilities()">{{ i18n.t('common.retry') }}</button>
    </div>
    <div class="composer-editor">
      <div
        class="composer-field"
        :class="{ 'has-delivery-chip': deliveryMode === 'queue' }"
        :style="{ '--delivery-width': `${deliveryWidth}px` }"
      >
        <span
          v-if="deliveryMode === 'queue'"
          ref="deliveryChip"
          class="composer-delivery-chip"
          draggable="false"
          @dragstart.prevent
        >
          <Icon name="queue" />
          <span>queue</span>
          <button
            type="button"
            class="composer-delivery-clear"
            :aria-label="tr('取消排队发送', 'Remove queued delivery mode')"
            @mousedown.prevent
            @click="clearDeliveryMode"
          >
            <Icon name="x" />
          </button>
        </span>
        <InlineMessageEditor
          ref="ta"
          :scope="submissionKey"
          :navigation="live || start"
          :attachments="attachments"
          @activate="openAttachmentPreview"
          :placeholder="
            start
              ? 'Wish your dreams come true ...'
              : running
                ? i18n.t('chat.placeholderRunning')
                : i18n.t('chat.placeholder')
          "
          :label="i18n.t('chat.placeholder')"
          :text="editorText"
          @update:text="onEditorInput"
          @keydown="onKeydown"
          @paste="onEditorPaste"
        />
      </div>
    </div>
    <div class="composer-footer">
      <div class="composer-actions">
        <Menu :items="menuItems" keep-composer side="top" align="start" @select="chooseAction">
          <template #trigger>
            <button
              type="button"
              class="btn ghost icon-only composer-menu"
              @mousedown.prevent
              :class="{ configured: !!createSession }"
              :aria-label="i18n.t('chatbar.more')"
            >
              <Icon name="plus" />
            </button>
          </template>
        </Menu>
        <slot name="tools" />
      </div>
      <Modal
        v-if="stopTarget"
        :open="true"
        compact
        content-class="stop-session-dialog"
        :title="tr('停止当前任务？', 'Stop current task?')"
        @close="stopTarget = undefined"
      >
        <p>
          {{
            tr(
              '将中断当前会话正在进行的工作。会话记录会保留。',
              'Interrupt work in this conversation? History will be kept.',
            )
          }}
        </p>
        <template #footer>
          <button type="button" class="btn ghost" data-initial-focus @click="stopTarget = undefined">
            {{ tr('取消', 'Cancel') }}
          </button>
          <button type="button" class="btn danger solid" @click="confirmStop">{{ tr('确认停止', 'Stop task') }}</button>
        </template>
      </Modal>
      <Modal
        v-if="recordingHelp"
        :open="true"
        compact
        content-class="recording-help"
        :title="tr('录音', 'Record audio')"
        @close="recordingHelp = false"
      >
        {{
          windowSecure
            ? tr(
                '当前浏览器不支持直接录音，可以选择已有的录音文件。',
                'This browser cannot record audio here. Choose an existing recording instead.',
              )
            : tr(
                '浏览器只允许在安全连接下使用麦克风。请用 HTTPS 打开 Wish，或选择已有的录音文件。',
                'Your browser requires a secure connection for the microphone. Open Wish over HTTPS or choose an existing recording.',
              )
        }}
        <template #footer>
          <button type="button" class="btn ghost" @click="recordingHelp = false">{{ tr('取消', 'Cancel') }}</button>
          <button
            type="button"
            class="btn primary"
            @click="
              recordingHelp = false;
              chooseAction('audio');
            "
          >
            {{ tr('选择录音', 'Choose recording') }}
          </button>
        </template>
      </Modal>
      <CameraCapture v-if="cameraOpen" @close="cameraOpen = false" @capture="captured(transferAttachment($event))" />
      <VoiceRecorder
        v-if="voiceAvailable"
        ref="voice"
        :key="submissionKey"
        :shortcut="showVoice"
        @recorded="recorded"
      />
      <ComposerSendButtons
        v-if="!showVoice"
        :running="running"
        :sending="sending"
        :can-send="canSend"
        :can-create="canCreate"
        :queueable="queueable"
        :show-shortcut="!mobile"
        @send="submit()"
        @create="createEmptySession()"
        @stop="onStop()"
      />
    </div>
  </div>
</template>
<style scoped>
.composer-recovery {
  max-height: 12rem;
  overflow: auto;
  overscroll-behavior: contain;
}
</style>
