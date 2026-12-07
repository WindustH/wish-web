<script setup lang="ts">
import { computed } from 'vue';
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { tr } from '../../core/i18n/tr.ts';

import { prefs } from '../../core/state/prefsSlice.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { gestures } from '../../core/state/gesturesSlice.ts';
import type { TouchGestureAction, TouchGestureId } from '../../core/gestures.ts';
import SelectField from '../../domain/providers/SelectField.vue';
import { browserShortcutKeys, shortcutLabel, type BrowserShortcut } from '../../core/shortcuts.ts';
import { canCaptureTabKeys, capturingTabKeys, enterTabCapture } from '../../ui/tabShortcutCapture.ts';
import Icon from '../../ui/components/Icon.vue';
import { useRouter } from 'vue-router';
const router = useRouter();
defineProps<{ browserPage?: boolean }>();

const browserCommands = computed(() => [
  { id: 'find' as const, label: tr('浏览器查找', 'Browser find') },
  { id: 'caretBrowsing' as const, label: tr('光标浏览', 'Caret browsing') },
  { id: 'closeTab' as const, label: tr('关闭标签页', 'Close tab') },
  { id: 'newTab' as const, label: tr('新建标签页', 'New tab') },
  { id: 'reopenTab' as const, label: tr('恢复已关闭的标签页', 'Reopen closed tab') },
  { id: 'privateWindow' as const, label: tr('打开隐私窗口', 'Open private window') },
  { id: 'print' as const, label: tr('打印', 'Print') },
  { id: 'save' as const, label: tr('保存网页', 'Save page') },
  { id: 'devTools' as const, label: tr('开发者工具', 'Developer tools') },
]);
const blocked = computed(() => shortcuts.value.value.blockedBrowser);
const gesturePrefs = computed(() => gestures.value.value);
const gestureRows = computed(() => [
  { id: 'twoFingerSwipeDown' as TouchGestureId, label: tr('双指下滑', 'Two-finger swipe down') },
  { id: 'twoFingerSwipeUp' as TouchGestureId, label: tr('双指上滑', 'Two-finger swipe up') },
]);
const gestureActionOptions = computed(() => [
  { value: 'commandPalette', label: tr('命令面板', 'Command palette') },
  { value: 'quickSwitchSessions', label: tr('快速切换会话', 'Quick switch sessions') },
  { value: 'quickSwitchFiles', label: tr('快速切换文件', 'Quick switch files') },
  { value: 'newSession', label: tr('新建会话', 'New session') },
  { value: 'none', label: tr('关闭', 'Off') },
]);
function browserLabel(id: BrowserShortcut) {
  if (id === 'closeTab' || id === 'newTab') return shortcutLabel({ key: browserShortcutKeys[id], ctrl: true });
  if (id === 'reopenTab' || id === 'privateWindow')
    return shortcutLabel({ key: browserShortcutKeys[id], ctrl: true, shift: true });
  if (id === 'find') return 'Ctrl / ⌘ + F · F3 / Shift + F3 · Ctrl / ⌘ + G / Ctrl / ⌘ + Shift + G';
  if (id === 'caretBrowsing') return 'F7';
  if (id === 'devTools') return 'F12 · Ctrl + Shift + I / J / C · ⌘ + Alt + I / J / C';
  return `${shortcutLabel({ key: browserShortcutKeys[id], ctrl: true })} · ${shortcutLabel({ key: browserShortcutKeys[id], meta: true })}`;
}
</script>

<template>
  <div class="shortcut-settings" data-keyboard-boundary>
    <template v-if="!browserPage">
      <section class="set-section">
        <div class="set-card">
          <div class="set-row inline">
            <span class="settings-link-label"><Icon name="keyboard" />{{ tr('键位绑定', 'Key bindings') }}</span>
            <button class="btn settings-page-link" @click="router.push('/settings?section=shortcuts&advanced=keymap')">
              {{ tr('打开键位表', 'Open keymap') }}<Icon name="arrow-up-right" :size="15" />
            </button>
          </div>
        </div>
      </section>
      <section class="set-section">
        <header class="set-section-head">
          <h3>{{ tr('消息输入', 'Message input') }}</h3>
        </header>
        <div class="set-card">
          <div class="set-row inline toggle-row shortcut-row">
            <div class="set-label shortcut-name">
              <label for="send-on-enter">{{ tr('按 Enter 发送消息', 'Send with Enter') }}</label>
              <small>{{
                prefs.sendOnEnter.value
                  ? tr('Shift + Enter 换行', 'Shift + Enter for a new line')
                  : tr('Enter 换行，Ctrl / ⌘ + Enter 发送', 'Enter for a new line; Ctrl / ⌘ + Enter to send')
              }}</small>
            </div>
            <SwitchRoot
              id="send-on-enter"
              class="cfg-switch"
              :model-value="prefs.sendOnEnter.value"
              @update:model-value="prefs.setSendOnEnter"
              ><SwitchThumb class="cfg-switch-thumb"
            /></SwitchRoot>
          </div>
        </div>
      </section>
      <section class="set-section">
        <header class="set-section-head">
          <h3>{{ tr('触摸手势', 'Touch gestures') }}</h3>
        </header>
        <div class="set-card">
          <div class="set-row inline toggle-row shortcut-row">
            <div class="set-label shortcut-name">
              <label for="touch-gestures-enabled">{{ tr('启用触摸手势', 'Enable touch gestures') }}</label>
              <small>{{
                tr(
                  '在触屏设备上通过双指滑动快速打开面板，不影响图片与 PDF 缩放。',
                  'Use two-finger swipes on touchscreens without interfering with image or PDF pinch zoom.',
                )
              }}</small>
            </div>
            <SwitchRoot
              id="touch-gestures-enabled"
              class="cfg-switch"
              :model-value="gesturePrefs.enabled"
              @update:model-value="gestures.setEnabled"
              ><SwitchThumb class="cfg-switch-thumb"
            /></SwitchRoot>
          </div>
          <template v-if="gesturePrefs.enabled">
            <div v-for="gesture in gestureRows" :key="gesture.id" class="set-row inline toggle-row shortcut-row">
              <div class="set-label shortcut-name">
                <label :for="`gesture-${gesture.id}`">{{ gesture.label }}</label>
              </div>
              <SelectField
                :id="`gesture-${gesture.id}`"
                :aria-label="gesture.label"
                mobile-page
                :model-value="gesturePrefs.bindings[gesture.id]"
                :options="gestureActionOptions"
                @update:model-value="(value) => gestures.setBinding(gesture.id, value as TouchGestureAction)"
              />
            </div>
          </template>
        </div>
      </section>
      <section class="set-section">
        <div class="set-card">
          <div class="set-row inline">
            <span class="settings-link-label"><Icon name="globe" />{{ tr('浏览器快捷键', 'Browser shortcuts') }}</span>
            <button class="btn settings-page-link" @click="router.push('/settings?section=shortcuts&advanced=browser')">
              {{ tr('查看快捷键', 'View shortcuts') }}<Icon name="arrow-up-right" :size="15" />
            </button>
          </div>
        </div>
      </section>
    </template>
    <section v-else class="set-section">
      <header class="set-section-head">
        <p>
          {{
            tr(
              '开启表示允许，关闭表示禁用。绑定了应用动作时，仍执行应用动作。',
              'On allows the browser action; off disables it. Any assigned app command still runs.',
            )
          }}
        </p>
      </header>
      <div class="set-card">
        <div v-for="command in browserCommands" :key="command.id" class="set-row inline toggle-row shortcut-row">
          <div class="set-label shortcut-name">
            <label :for="`browser-${command.id}`">{{ command.label }}</label><small>{{
              browserLabel(command.id)
            }}</small>
          </div>
          <SwitchRoot
            :id="`browser-${command.id}`"
            class="cfg-switch"
            :model-value="!blocked[command.id]"
            @update:model-value="shortcuts.setBrowserBlocked(command.id, !$event)"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
      </div>
      <div v-if="blocked.closeTab || blocked.newTab || blocked.reopenTab || blocked.privateWindow" class="tab-capture">
        <small>{{
          tr(
            '浏览器可能保留标签页或窗口快捷键。支持键盘锁定的浏览器可在全屏下拦截。',
            'Browsers may reserve tab and window shortcuts. Fullscreen capture is available in browsers that support keyboard lock.',
          )
        }}</small>
        <button
          v-if="canCaptureTabKeys()"
          type="button"
          class="btn sm"
          :disabled="capturingTabKeys"
          @click="enterTabCapture"
        >
          {{
            capturingTabKeys
              ? tr('全屏拦截已启用', 'Fullscreen capture active')
              : tr('全屏拦截', 'Capture in fullscreen')
          }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tab-capture {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 4px;
  color: var(--fg-subtle);
}
.tab-capture button {
  flex: none;
}
.shortcut-name small {
  overflow-wrap: anywhere;
}
</style>
