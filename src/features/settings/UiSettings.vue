<script setup lang="ts">
import { cfg } from '../../core/config.ts';
import { isNativeApp } from '../../platform/native.ts';
import { hasDeviceBrowser } from '../sessions/sidebarViews.ts';
import Icon from '../../ui/components/Icon.vue';
import { computed, ref, watch } from 'vue';
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { theme } from '../../core/theme/index.ts';
import { i18n } from '../../core/i18n/index.ts';
import { DEFAULT_BROWSER_HOMEPAGE, normalizeBrowserHomepage, prefs } from '../../core/state/prefsSlice.ts';
import { platform, tryPlatform } from '../../platform/index.ts';
import { showError } from '../../ui/errorDialog.ts';
import { toast } from '../../ui/toast.ts';
import { needRefresh, checkWebUpdate } from '../../ui/pwa.ts';
import { clearCached } from '../../core/util/responseCache.ts';
import { keepConnection } from '../../core/connection.ts';
import { tr } from '../../core/i18n/tr.ts';
import SettingHint from '../../domain/settings/SettingHint.vue';
import SelectField from '../../domain/providers/SelectField.vue';
import Modal from '../../ui/components/Modal.vue';

defineProps<{ section: string }>();
const keepAwakeSupported = platform('app').supportsWakeLock !== false;
const { mode } = theme;
const { choice: localeChoice } = i18n;
const { notifyOnFailure, keepAwake, textSize, originalImages, browserHomepage } = prefs;
const homepageInput = ref(browserHomepage.value);
const homepageError = ref('');
watch(browserHomepage, (value) => {
  homepageInput.value = value;
  homepageError.value = '';
});
function commitHomepage() {
  const normalized = normalizeBrowserHomepage(homepageInput.value);
  if (!normalized) {
    homepageError.value = tr('请输入有效的 http:// 或 https:// 网址', 'Enter a valid http:// or https:// URL');
    return;
  }
  homepageError.value = '';
  homepageInput.value = prefs.setBrowserHomepage(normalized);
}
function resetHomepage() {
  homepageError.value = '';
  homepageInput.value = prefs.setBrowserHomepage(DEFAULT_BROWSER_HOMEPAGE);
}
// Shares of this device's standard text size; a phone's standard is a step larger than a desktop's.
const textSizes = computed(() => [
  { value: '0.9', label: tr('小', 'Small') },
  { value: '1', label: tr('标准', 'Standard') },
  { value: '1.1', label: tr('大', 'Large') },
  { value: '1.2', label: tr('特大', 'Larger') },
]);
const app = platform('app');
const clearOpen = ref(false);
const checkingUpdate = ref(false);
async function checkUpdate() {
  if (checkingUpdate.value) return;
  checkingUpdate.value = true;
  try {
    if (needRefresh.value) return;
    const state = await checkWebUpdate();
    if (state === 'current') {
      toast(tr('当前已是最新版本。', 'You are up to date.'));
      return;
    }
    if (state === 'waiting')
      toast(
        tr(
          '发现新版本，正在准备更新。准备好后会提示你。',
          'A new version is being prepared. You will be prompted when it is ready.',
        ),
      );
    // Other states open the shared update confirmation. Never reload mid-session.
  } catch (error) {
    showError({ title: tr('无法检查更新', 'Could not check for updates'), error });
  } finally {
    checkingUpdate.value = false;
  }
}

const notificationsFailed = (error: unknown) =>
  showError({ title: tr('无法开启通知', 'Could not turn on notifications'), error });
async function setNotifications(enabled: boolean) {
  if (!enabled) {
    prefs.setNotifyOnFailure(false);
    return;
  }
  try {
    const notify = platform('notify');
    if (!notify.isSupported) {
      notificationsFailed(tr('此浏览器不支持系统通知。', 'This browser does not support system notifications.'));
      return;
    }
    if ((await notify.request()) !== 'granted') {
      notificationsFailed(tr('请先在浏览器中允许通知。', 'Allow notifications in your browser first.'));
      return;
    }
    prefs.setNotifyOnFailure(true);
  } catch (error) {
    notificationsFailed(error);
  }
}
async function install() {
  try {
    toast(
      (await app.promptInstall())
        ? tr('安装请求已提交。', 'Installation requested.')
        : tr(
            '可以从浏览器菜单选择“安装应用”或“添加到主屏幕”。',
            'Choose Install app or Add to home screen from your browser menu.',
          ),
    );
  } catch (error) {
    showError({ title: tr('无法安装', 'Could not install'), error });
  }
}
async function clearPreferences() {
  try {
    const restoreConnection = keepConnection();
    platform('storage').clear();
    restoreConnection();
    await Promise.all([clearCached(), tryPlatform('draftFiles')?.clear()]);
    clearOpen.value = false;
    toast(
      tr(
        '已清除本地设置。下次打开页面时使用默认设置。',
        'Local preferences cleared. Defaults will be used when you next open the page.',
      ),
    );
  } catch (error) {
    showError({ title: tr('无法清除本地数据', 'Could not clear local data'), error });
  }
}
</script>

<template>
  <div class="ui-settings">
    <section
      v-if="section === 'ui'"
      id="settings-ui-appearance"
      class="set-section"
      aria-labelledby="settings-ui-appearance-heading"
    >
      <header class="set-section-head">
        <h3 id="settings-ui-appearance-heading">{{ tr('显示设置', 'Display') }}</h3>
      </header>
      <div class="set-card">
        <div data-setting="theme" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="ui-theme">{{ tr('主题', 'Theme') }}</label>
            </span>
          </div>
          <SelectField
            :aria-label="tr('主题', 'Theme')"
            mobile-page
            segmented
            id="ui-theme"
            :model-value="mode"
            :options="[
              { value: 'auto', icon: 'monitor', label: tr('跟随系统', 'Follow system') },
              { value: 'light', icon: 'sun', label: tr('浅色', 'Light') },
              { value: 'dark', icon: 'moon', label: tr('深色', 'Dark') },
            ]"
            @update:model-value="theme.setMode"
          />
        </div>
        <div data-setting="text" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="ui-text-size">{{ tr('字体大小', 'Text size') }}</label>
            </span>
          </div>
          <SelectField
            :aria-label="tr('字体大小', 'Text size')"
            mobile-page
            segmented="always"
            id="ui-text-size"
            :model-value="String(textSize)"
            :options="textSizes"
            @update:model-value="(value) => prefs.setTextSize(Number(value))"
          />
        </div>
        <div data-setting="language" class="set-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="ui-language">{{ tr('界面语言', 'Language') }}</label>
            </span>
          </div>
          <SelectField
            :aria-label="tr('界面语言', 'Language')"
            mobile-page
            id="ui-language"
            :model-value="localeChoice"
            :options="[
              { value: 'auto', label: tr('跟随系统', 'Follow system') },
              { value: 'zh', label: '中文' },
              { value: 'en', label: 'English' },
            ]"
            @update:model-value="i18n.setChoice"
          />
        </div>
      </div>
    </section>
    <section
      v-if="section === 'behavior'"
      id="settings-ui-input"
      class="set-section"
      aria-labelledby="settings-ui-input-heading"
    >
      <header class="set-section-head">
        <h3 id="settings-ui-input-heading">{{ tr('会话行为', 'Session behavior') }}</h3>
      </header>
      <div class="set-card">
        <div data-setting="images" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="original-images">{{ tr('总是使用原图', 'Always use original images') }}</label>

              <SettingHint
                icon-only
                id="original-images-hint"
                :text="
                  tr(
                    '关闭时，对话和库使用较小的预览图，查看详情时加载原图。',
                    'When off, chat and Library use smaller previews; opening details loads the original.',
                  )
                "
              />
            </span>
          </div>
          <SwitchRoot
            id="original-images"
            aria-describedby="original-images-hint"
            :model-value="originalImages"
            class="cfg-switch"
            @update:model-value="prefs.setOriginalImages"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
        <div data-setting="notifications" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="failure-notifications">{{ tr('后台会话通知', 'Background session notifications') }}</label>

              <SettingHint
                icon-only
                id="failure-notifications-hint"
                :text="
                  tr(
                    '页面在后台时，会话转为空闲、运行失败或模型提问都会触发系统通知。',
                    'Show a system notification when a session becomes idle, a run fails, or the model asks a question while the page is in the background.',
                  )
                "
            /></span>
          </div>
          <SwitchRoot
            id="failure-notifications"
            aria-describedby="failure-notifications-hint"
            :model-value="notifyOnFailure"
            class="cfg-switch"
            @update:model-value="setNotifications"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
        <div v-if="keepAwakeSupported" data-setting="awake" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="keep-awake">{{ tr('运行时保持屏幕唤醒', 'Keep screen awake while running') }}</label>
            </span>
          </div>
          <SwitchRoot
            id="keep-awake"
            :model-value="keepAwake"
            class="cfg-switch"
            @update:model-value="prefs.setKeepAwake"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
      </div>
    </section>
    <section
      v-if="section === 'behavior' && hasDeviceBrowser"
      id="settings-ui-browser"
      class="set-section"
      aria-labelledby="settings-ui-browser-heading"
    >
      <header class="set-section-head">
        <h3 id="settings-ui-browser-heading">{{ tr('侧栏浏览器', 'Sidebar browser') }}</h3>
      </header>
      <div class="set-card">
        <div data-setting="homepage" class="set-row">
          <div class="set-label">
            <span class="set-field-heading">
              <label for="ui-browser-homepage">{{ tr('默认主页', 'Default homepage') }}</label>
            </span>
            <small>{{
              tr(
                '打开侧栏浏览器时自动加载，留空则恢复为 Google。',
                'Loaded when opening the sidebar browser; leave blank for Google.',
              )
            }}</small>
          </div>
          <div class="homepage-field">
            <input
              id="ui-browser-homepage"
              v-model="homepageInput"
              class="input"
              type="url"
              :placeholder="DEFAULT_BROWSER_HOMEPAGE"
              inputmode="url"
              autocomplete="off"
              autocapitalize="none"
              :spellcheck="false"
              @blur="commitHomepage"
              @keydown.enter.prevent="commitHomepage"
              @keydown="(e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && commitHomepage()"
            />
            <button
              v-if="browserHomepage !== DEFAULT_BROWSER_HOMEPAGE || homepageInput.trim() !== DEFAULT_BROWSER_HOMEPAGE"
              type="button"
              class="btn ghost sm"
              @click="resetHomepage"
            >
              {{ tr('恢复默认', 'Reset') }}
            </button>
          </div>
        </div>
      </div>
      <p v-if="homepageError" class="homepage-error" role="alert">{{ homepageError }}</p>
    </section>
    <section
      v-if="section === 'application'"
      id="settings-ui-local"
      class="set-section"
      aria-labelledby="settings-ui-local-heading"
    >
      <header class="set-section-head">
        <h3 id="settings-ui-local-heading">{{ tr('应用信息', 'Application') }}</h3>
      </header>
      <div class="set-card">
        <div class="set-row inline toggle-row" data-setting="version">
          <span class="set-label"
            ><span>{{ tr('当前版本', 'Version') }}</span></span
          ><span class="set-mono">{{ cfg.meta.appVersion }}</span>
        </div>
        <div v-if="!isNativeApp()" data-setting="update" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <span>{{ tr('Web 更新', 'Web updates') }}</span>

              <SettingHint
                icon-only
                :text="
                  tr(
                    '向服务器检查当前 Web 界面是否有新版本。更新前会征求确认；局域网 HTTP 也能使用。',
                    'Check the server for a new Web build. You will be asked before reloading; also works over LAN HTTP.',
                  )
                "
            /></span>
          </div>
          <button id="ui-check-update" type="button" class="btn" :disabled="checkingUpdate" @click="checkUpdate">
            {{ checkingUpdate ? tr('正在检查…', 'Checking…') : tr('检查更新', 'Check for updates') }}
          </button>
        </div>
        <div v-if="!isNativeApp()" data-setting="install" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <span>{{ tr('安装 Wish', 'Install Wish') }}</span>
            </span>
          </div>
          <button id="ui-install" class="btn" @click="install">
            <Icon name="download" :size="16" />{{ tr('安装', 'Install') }}
          </button>
        </div>
      </div>
    </section>
    <section v-if="section === 'application'" class="set-section">
      <header class="set-section-head">
        <h3>{{ tr('本地数据', 'Local data') }}</h3>
      </header>
      <div class="set-card">
        <div data-setting="clear" class="set-row inline toggle-row">
          <div class="set-label">
            <span class="set-field-heading">
              <span>{{ tr('本地设置', 'Local preferences') }}</span>

              <SettingHint
                icon-only
                :text="
                  tr(
                    '清除浏览器保存的偏好、输入草稿和缓存的模型列表与统计。后端会话不受影响。',
                    'Clear preferences, drafts and cached model lists and statistics stored in this browser. Server sessions remain available.',
                  )
                "
            /></span>
          </div>
          <button id="ui-clear-local" class="btn danger" @click="clearOpen = true">
            {{ tr('清除本地数据', 'Clear local data') }}
          </button>
        </div>
      </div>
    </section>
    <Modal compact :open="clearOpen" :title="tr('清除本地数据？', 'Clear local data?')" @close="clearOpen = false"
      ><p>
        {{
          tr(
            '将移除这个浏览器保存的界面偏好、消息草稿，以及缓存的模型列表和统计数据。',
            'Remove interface preferences, message drafts, and cached model lists and statistics saved in this browser.',
          )
        }}
      </p>
      <template #footer
        ><button class="btn ghost" @click="clearOpen = false">{{ tr('取消', 'Cancel') }}</button
        ><button class="btn danger" @click="clearPreferences">
          {{ tr('确认清除', 'Clear local data') }}
        </button></template
      ></Modal
    >
  </div>
</template>

<style scoped>
.homepage-field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  width: 100%;
}
.homepage-field .input {
  flex: 1;
  min-width: 0;
}
.homepage-error {
  margin: 6px 2px 0;
  font-size: 12.5px;
  color: var(--danger);
}
@media (max-width: 599px) {
  .set-row:has(#ui-text-size) {
    grid-template-columns: minmax(0, 1fr);
  }
  #ui-text-size {
    max-width: 100%;
    flex-wrap: wrap;
  }
}
</style>
