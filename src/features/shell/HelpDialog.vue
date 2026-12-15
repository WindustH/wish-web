<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { tr } from '../../core/i18n/tr.ts';
import { keyBinding, navigationKeyLabel, shortcutAction, shortcutLabel } from '../../core/shortcuts.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import AnimatedDetails from '../../ui/components/AnimatedDetails.vue';
import Icon from '../../ui/components/Icon.vue';
import KeyCaps from '../../ui/components/KeyCaps.vue';
import Modal from '../../ui/components/Modal.vue';
import { useKeyboardScope } from '../../ui/composables/useKeyboardScope.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { appActions, navigationActions } from '../settings/keymapActions.ts';

const emit = defineEmits<{ close: [] }>();
const mobile = useIsMobile();
const router = useRouter();
const dialog = ref<InstanceType<typeof Modal>>();
const results = ref<HTMLElement | null>(null);
const query = ref('');
const term = computed(() => query.value.trim().toLowerCase().replace(/\s+/g, ''));
const matches = (...values: string[]) =>
  values.some((value) => value.toLowerCase().replace(/\s+/g, '').includes(term.value));
watch(term, () => results.value?.scrollTo(0, 0));

// A second F1 closes help rather than opening the browser's own help. Plain
// character bindings still belong to the search field while typing.
useKeyboardScope(
  computed(() => results.value?.closest<HTMLElement>('[role="dialog"]') ?? null),
  (event) => {
    if (!/^F\d+$/.test(event.key) || shortcutAction(shortcuts.value.value, keyBinding(event)) !== 'openHelp')
      return false;
    if (!event.repeat) void dialog.value?.close();
    return true;
  },
);

const topics = computed(() =>
  [
    {
      icon: 'pencil',
      title: tr('开始新会话', 'Start a session'),
      body: tr(
        '在新会话中选择模型和推理强度，再确认输入框下方的工作目录。Wish 会在服务器的这个目录中执行命令。',
        'Choose a model and reasoning effort in a new session. Check the working directory below the message box: Wish runs commands in this folder on the server.',
      ),
    },
    {
      icon: 'paperclip',
      title: tr('添加图片、文件和录音', 'Add images, files and audio'),
      body: tr(
        '点输入框旁的「+」选择附件或录音。也可以直接粘贴图片，或把文件拖进输入框。发送前，点附件上的 × 可以移除它。',
        'Use + beside the message box to attach a file or record audio. You can also paste images or drag files into the message. Select × to remove an attachment before sending.',
      ),
    },
    {
      icon: 'quote',
      title: tr('引用一段或多条消息', 'Quote one or more messages'),
      body: tr(
        '选中文字后点「引用」。在触屏上，长按文字再拖动选区两端。跨消息选择时，每条消息会生成独立的引用，发送后点引用即可跳回原文。',
        'Select text and choose Quote. On a touchscreen, press and hold, then drag the handles. A selection across messages creates a separate quote for each. After sending, select a quote to jump to its source.',
      ),
    },
    {
      icon: 'queue',
      title: tr('排队发送或中断回答', 'Queue a message or stop a reply'),
      body: tr(
        '模型回答时发送新消息，消息会进入队列。打开队列可以拖动排序、编辑或移除待发消息。要中断当前回答，先清空输入框，再点停止按钮。',
        'Messages sent during a reply join the queue. Open the queue to drag messages into order, edit or remove them. To interrupt the current reply, use the Stop button with an empty message box.',
      ),
    },
    {
      icon: 'side-question',
      title: tr('用临时对话顺便提问', 'Ask a side question'),
      body: tr(
        '选中文字后点「临时对话」，或在快捷面板输入 btw 和你的问题。回答会显示在右侧栏，不打断当前任务，也不写入主对话。',
        'Select text and choose Side chat, or enter btw followed by your question in the quick palette. The answer appears in the right sidebar without interrupting the current task or adding messages to the main conversation.',
      ),
    },
    {
      icon: 'library',
      title: tr('查找会话文件和后台任务', 'Find files and background tasks'),
      body: tr(
        '打开右侧栏，在「库」中预览会话文件，在「本地文件」中浏览服务器目录。要查看仍在运行的命令和输出，打开「后台任务」。',
        'Open the right sidebar. Use Library to preview session files and File Explorer to browse server folders. Open Background tasks to check running commands and their output.',
      ),
    },
    {
      icon: 'keyboard',
      title: tr('自定义快捷键和触摸手势', 'Customize shortcuts and touch gestures'),
      body: tr(
        '在「设置 → 输入与交互」中调整 Enter 发送方式和双指滑动手势。进入「键位绑定」可修改或移除快捷键。单字母快捷键在输入文字时不会触发。',
        'Go to Settings → Input & controls to change how Enter sends messages and set two-finger gestures. Open Key bindings to change or remove shortcuts. Single-letter shortcuts are inactive while typing.',
      ),
    },
  ].filter((topic) => matches(topic.title, topic.body)),
);

const groups = computed(() => {
  const p = shortcuts.value.value;
  const nav = p.navigation;
  const rows = [
    {
      title: tr('消息输入', 'Message input'),
      items: [
        { label: tr('发送消息', 'Send message'), keys: prefs.sendOnEnter.value ? 'Enter' : 'Ctrl / ⌘ + Enter' },
        { label: tr('换行', 'New line'), keys: prefs.sendOnEnter.value ? 'Shift + Enter' : 'Enter' },
      ],
    },
    {
      title: tr('应用快捷键', 'Application shortcuts'),
      items: appActions.value.map(({ id, label }) => {
        const primary = p.bindings[id];
        const keys = primary ? [shortcutLabel(primary)] : [];
        for (const row of p.alternates) if (row.action === id) keys.push(shortcutLabel(row.binding));
        return { label, keys: keys.join(' / ') };
      }),
    },
    {
      title: tr('键盘导航', 'Keyboard navigation'),
      items: nav.enabled
        ? navigationActions.value.map(({ id, label }) => {
            const primary = nav.keys[id];
            const keys = primary ? [navigationKeyLabel(primary)] : [];
            for (const row of nav.alternates) if (row.action === id) keys.push(navigationKeyLabel(row.key));
            return { label, keys: keys.join(' / ') };
          })
        : [],
    },
  ];
  return rows
    .map(({ title, items }) => ({
      title,
      items: items.filter((item) => item.keys && matches(title, item.label, item.keys)),
    }))
    .filter((group) => group.items.length);
});
</script>

<template>
  <Modal
    ref="dialog"
    :open="true"
    :page="mobile"
    :title="tr('帮助', 'Help')"
    content-class="help-dialog"
    body-scroll="content"
    @close="emit('close')"
  >
    <label class="help-search">
      <Icon name="search" :size="17" />
      <input
        v-model="query"
        type="search"
        :aria-label="tr('搜索帮助', 'Search help')"
        :placeholder="tr('搜索用法、操作或按键…', 'Search topics, actions or keys…')"
      />
    </label>
    <div ref="results" class="modal-scroll-region help-results" tabindex="0" data-initial-focus>
      <section v-if="topics.length">
        <h3>{{ tr('使用指南', 'Quick guide') }}</h3>
        <AnimatedDetails v-for="topic in topics" :key="topic.icon" :open="!!term">
          <summary>
            <Icon :name="topic.icon" :size="17" />{{ topic.title
            }}<Icon name="chevron-right" class="disclosure" :size="15" />
          </summary>
          <p>{{ topic.body }}</p>
        </AnimatedDetails>
      </section>
      <section v-for="group in groups" :key="group.title">
        <h3>{{ group.title }}</h3>
        <div v-for="item in group.items" :key="item.label" class="help-binding">
          <span>{{ item.label }}</span><KeyCaps :label="item.keys" />
        </div>
      </section>
      <p v-if="!topics.length && !groups.length" class="help-empty" role="status">
        {{ tr('没有找到匹配的用法或快捷键', 'No matching topics or shortcuts') }}
      </p>
    </div>
    <template #actions>
      <button
        type="button"
        class="btn ghost sm"
        @click="
          dialog?.close();
          router.push('/settings?section=shortcuts&advanced=keymap');
        "
      >
        <Icon name="keyboard" :size="16" />{{ tr('键位绑定', 'Key bindings') }}
      </button>
    </template>
  </Modal>
</template>

<style scoped>
:global(.modal-card.help-dialog:not(.modal-page)) {
  width: min(92vw, 38rem);
  height: 44rem;
}
/* The list owns the full width; only its contents and the fixed search are inset. */
:global(.modal-card.help-dialog > .modal-body) {
  padding-inline: 0;
  padding-bottom: 0;
}
:global(.help-dialog.modal-page) {
  --help-inset: 20px;
}
.help-search {
  margin-inline: var(--help-inset, var(--window-inset));
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  margin-bottom: 6px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--bg);
  color: var(--fg-muted);
}
.help-search:focus-within {
  border-color: var(--accent);
}
.help-search input {
  font: inherit;
  font-size: 14px;
  color: var(--fg);
  background: transparent;
  outline: none;
  border: 0;
  min-width: 0;
  flex: 1;
  padding: 0;
}
.help-results {
  padding: 0 var(--help-inset, var(--window-inset)) 14px;
  overflow: auto;
  overscroll-behavior: contain;
  outline: none;
  font-size: 14px;
}
.help-results::-webkit-scrollbar {
  width: 4px;
}
.help-results::-webkit-scrollbar-thumb {
  border: 0;
}
h3 {
  margin: 18px 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
}
section:first-child h3 {
  margin-top: 10px;
}
summary,
.help-binding {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 4px;
}
summary {
  list-style: none;
  cursor: pointer;
  border-radius: 8px;
}
summary::-webkit-details-marker {
  display: none;
}
summary .icon {
  color: var(--fg-muted);
  flex-shrink: 0;
}
.disclosure {
  margin-left: auto;
}
details[open] .disclosure {
  transform: rotate(90deg);
}
@media (hover: hover) {
  summary:hover {
    background: var(--bg-hover);
  }
}
p {
  margin: 0;
  padding: 0 20px 12px 31px;
  color: var(--fg-muted);
  line-height: 1.7;
  user-select: text;
}
.help-empty {
  padding: 36px 0;
  text-align: center;
}
.help-binding {
  justify-content: space-between;
}
.help-binding + .help-binding {
  border-top: 1px solid var(--line);
}
.help-binding .keycaps {
  max-width: 62%;
}
</style>
