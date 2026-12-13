<script setup lang="ts">
import type { SessionPanel } from './sidebarViews.ts';
import { computed, onActivated, onDeactivated, ref, useTemplateRef, watch } from 'vue';
import { createWebsite, sessionSetTools } from '../../core/api/endpoints.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { DEFAULT_BROWSER_HOMEPAGE, normalizeBrowserHomepage, prefs } from '../../core/state/prefsSlice.ts';
import { openExternalUrl } from '../../platform/native.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import Modal from '../../ui/components/Modal.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import PageRegion from '../../domain/media/PageRegion.vue';
import { useSessionBrowser } from './useSessionBrowser.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useSurfaceOcclusion } from '../../ui/composables/useSurfaceOcclusion.ts';

export interface BrowserNavigationRequest {
  url: string;
  seq: number;
}

const props = withDefaults(
  defineProps<{
    session: string;
    mobile: boolean;
    enabled: boolean;
    open: boolean;
    embedded?: boolean;
    occludedByHost?: boolean;
    navigation?: BrowserNavigationRequest;
  }>(),
  { embedded: false, occludedByHost: false },
);

const emit = defineEmits<{
  close: [];
  navigate: [view: SessionPanel];
  pageInfo: [info: { title: string; url: string }];
}>();

const menuOpen = ref(false);
const homepageDialogOpen = ref(false);
const homepageDraft = ref('');
const homepageDraftError = ref('');
const addressFocused = ref(false);
const savingWebsite = ref(false);
const pageActive = usePageActivity();
const mountedPage = ref(true);
onActivated(() => {
  mountedPage.value = true;
});
onDeactivated(() => {
  mountedPage.value = false;
});
const surface = useTemplateRef<HTMLElement>('surface');
const occluded = useSurfaceOcclusion(surface);
watch(
  () => props.open,
  () => {
    menuOpen.value = false;
  },
);
const frozen = ref(false);
const browserTools = ref<HTMLElement>();
const {
  snapshot,
  address,
  pageTitle,
  navigating,
  status,
  pageCreated,
  error,
  openAddress,
  goBack,
  goForward,
  reload,
  connect,
} = useSessionBrowser(
  props.session,
  () => props.enabled,
  surface,
  () =>
    props.open &&
    pageActive.value &&
    mountedPage.value &&
    !menuOpen.value &&
    !homepageDialogOpen.value &&
    !props.occludedByHost &&
    !occluded.value &&
    !frozen.value,
);

watch([pageTitle, address], ([title, url]) => {
  emit('pageInfo', { title, url });
});

let handledNavSeq = 0;
let autoEnableTriedSeq = 0;
const autoLoadedHomepage = ref(false);
// The immediate navigation watcher reads this while auto-enabling the browser.
const enabling = ref(false);

const pendingExternalUrl = computed(() =>
  props.navigation && props.navigation.seq > handledNavSeq ? props.navigation.url : '',
);

watch(
  () => props.enabled,
  (enabled) => {
    if (!enabled) autoLoadedHomepage.value = false;
  },
);

watch(
  [() => props.navigation, () => props.enabled, status, () => props.open, navigating],
  ([nav, enabled, st, open, busy]) => {
    if (!open) return;
    if (nav && nav.seq > handledNavSeq) {
      if (!enabled) {
        if (!enabling.value && autoEnableTriedSeq !== nav.seq) {
          autoEnableTriedSeq = nav.seq;
          void enableBrowser();
        }
        return;
      }
      if (st !== 'ready' || busy) return;
      handledNavSeq = nav.seq;
      autoLoadedHomepage.value = true;
      address.value = nav.url;
      void openAddress(nav.url);
      return;
    }
    if (enabled && st === 'ready' && !busy && !pageCreated.value && !autoLoadedHomepage.value) {
      autoLoadedHomepage.value = true;
      const home = prefs.browserHomepage.value;
      address.value = home;
      void openAddress(home);
    }
  },
  { immediate: true },
);

async function enableBrowser() {
  const id = props.session;
  enabling.value = true;
  error.value = '';
  try {
    chat.adoptSnapshot(id, await sessionSetTools(id, { browser: true }));
  } catch (e) {
    error.value = describeError(e).message;
  } finally {
    enabling.value = false;
  }
}

function goHome() {
  const home = prefs.browserHomepage.value;
  address.value = home;
  void openAddress(home);
}

function openExternal(target?: string) {
  const url = (target ?? address.value).trim();
  if (!url) return;
  const normalized = url.includes('://') ? url : `https://${url}`;
  void openExternalUrl(normalized).catch((err) => {
    toast(describeError(err).message, { tone: 'error' });
  });
}

function setCurrentAsHomepage() {
  const normalized = normalizeBrowserHomepage(address.value);
  if (!normalized) {
    toast(tr('当前地址无法设为默认主页', 'Current URL cannot be set as homepage'), { tone: 'error' });
    return;
  }
  prefs.setBrowserHomepage(normalized);
  toast(tr('已设为默认主页', 'Default homepage updated'));
}

function openHomepageDialog() {
  homepageDraft.value = prefs.browserHomepage.value;
  homepageDraftError.value = '';
  homepageDialogOpen.value = true;
}

function saveHomepageDialog() {
  const normalized = normalizeBrowserHomepage(homepageDraft.value);
  if (!normalized) {
    homepageDraftError.value = tr('请输入有效的 http:// 或 https:// 网址', 'Enter a valid http:// or https:// URL');
    return;
  }
  prefs.setBrowserHomepage(normalized);
  homepageDialogOpen.value = false;
  toast(tr('默认主页已更新', 'Default homepage updated'));
}

function resetHomepageDialog() {
  homepageDraft.value = DEFAULT_BROWSER_HOMEPAGE;
  homepageDraftError.value = '';
}

async function saveWebsite() {
  const url = address.value.trim();
  if (!url || savingWebsite.value) return;
  savingWebsite.value = true;
  try {
    const normalized = url.includes('://') ? url : `https://${url}`;
    await createWebsite(props.session, { url: normalized, name: pageTitle.value || undefined, parent: null });
    toast(tr('已保存到文件库', 'Saved website to Library'));
  } catch (err) {
    toast(describeError(err).message, { tone: 'error' });
  } finally {
    savingWebsite.value = false;
  }
}

const moreItems = computed<MenuItem[]>(() => {
  const hasAddress = !!address.value.trim();
  if (props.mobile) {
    return [
      { key: 'forward', icon: 'chevron-right', label: tr('前进', 'Forward'), disabled: !pageCreated.value },
      { key: 'home', icon: 'house', label: tr('主页', 'Home') },
      {
        key: 'save-website',
        icon: 'bookmark',
        label: tr('保存到文件库', 'Save to Library'),
        disabled: !hasAddress || savingWebsite.value,
      },
      {
        key: 'external',
        icon: 'external-link',
        label: tr('在外部浏览器打开', 'Open externally'),
        disabled: !hasAddress,
      },
      {
        key: 'set-homepage',
        icon: 'house',
        label: tr('将当前页设为默认主页', 'Set current page as homepage'),
        disabled: !hasAddress,
        separator: true,
      },
      {
        key: 'edit-homepage',
        icon: 'tune',
        label: tr('更改默认主页…', 'Change default homepage…'),
      },
    ];
  }
  return [
    {
      key: 'set-homepage',
      icon: 'house',
      label: tr('将当前页设为默认主页', 'Set current page as homepage'),
      disabled: !hasAddress,
    },
    {
      key: 'edit-homepage',
      icon: 'tune',
      label: tr('更改默认主页…', 'Change default homepage…'),
    },
  ];
});

function onMoreSelect(key: string) {
  if (key === 'forward') void goForward();
  else if (key === 'home') goHome();
  else if (key === 'save-website') void saveWebsite();
  else if (key === 'external') openExternal();
  else if (key === 'set-homepage') setCurrentAsHomepage();
  else if (key === 'edit-homepage') openHomepageDialog();
}

function onFocusAddress(event: FocusEvent) {
  addressFocused.value = true;
  const target = event.target as HTMLInputElement | null;
  target?.select();
}

function onSubmitAddress(event: Event) {
  (event.currentTarget as HTMLFormElement)?.querySelector('input')?.blur();
  void openAddress();
}

defineExpose({ goBack, pageCreated });
</script>

<template>
  <div class="browser-embedded">
    <section class="browser-pane">
      <div v-if="!enabled" class="browser-empty">
        <button type="button" class="btn" :disabled="enabling" @click="enableBrowser">
          {{
            enabling
              ? tr('正在启用浏览器…', 'Enabling browser…')
              : tr('为此会话启用浏览器', 'Enable browser for this session')
          }}
        </button>
        <button v-if="pendingExternalUrl" type="button" class="btn ghost" @click="openExternal(pendingExternalUrl)">
          <Icon name="external-link" :size="15" />
          {{ tr('改用外部浏览器打开', 'Open in external browser instead') }}
        </button>
      </div>
      <header
        v-else-if="status === 'ready' || pageCreated"
        class="browser-toolbar"
        :class="{ 'is-loading': navigating, 'is-mobile-editing': mobile && addressFocused }"
        data-sheet-drag-ignore
      >
        <div v-if="!(mobile && addressFocused)" class="bt-nav">
          <button
            type="button"
            class="btn ghost icon-only"
            :disabled="!pageCreated"
            :title="tr('后退', 'Back')"
            :aria-label="tr('后退', 'Back')"
            @click="goBack"
          >
            <Icon name="arrow-left" />
          </button>
          <button
            v-if="!mobile"
            type="button"
            class="btn ghost icon-only"
            :disabled="!pageCreated"
            :title="tr('前进', 'Forward')"
            :aria-label="tr('前进', 'Forward')"
            @click="goForward"
          >
            <Icon name="chevron-right" />
          </button>
          <button
            v-if="!mobile"
            type="button"
            class="btn ghost icon-only"
            :disabled="!pageCreated || navigating"
            :title="tr('刷新', 'Reload')"
            :aria-label="tr('刷新', 'Reload')"
            @click="reload"
          >
            <Icon name="refresh-cw" :class="{ spin: navigating }" />
          </button>
          <button
            v-if="!mobile"
            type="button"
            class="btn ghost icon-only"
            :disabled="navigating"
            :title="tr('主页', 'Home')"
            :aria-label="tr('主页', 'Home')"
            @click="goHome"
          >
            <Icon name="house" />
          </button>
        </div>

        <form class="bt-pill" @submit.prevent="onSubmitAddress">
          <Icon :name="address ? 'info' : 'globe'" :size="15" class="bt-pill-leading" />
          <input
            v-model="address"
            class="bt-input"
            data-focus-input
            :aria-label="tr('网址', 'Address')"
            :placeholder="tr('输入网址…', 'Enter a URL…')"
            inputmode="url"
            enterkeyhint="go"
            autocapitalize="none"
            autocomplete="off"
            :spellcheck="false"
            required
            @focus="onFocusAddress"
            @blur="addressFocused = false"
          />
          <Icon v-if="navigating" name="loader-circle" :size="15" class="bt-pill-trailing spin" />
          <button
            v-else-if="mobile && pageCreated && !addressFocused"
            type="button"
            class="bt-inline-btn"
            :aria-label="tr('刷新', 'Reload')"
            @click="reload"
          >
            <Icon name="refresh-cw" :size="14" />
          </button>
          <button
            v-else-if="mobile && addressFocused && address"
            type="button"
            class="bt-inline-btn"
            :aria-label="tr('清空', 'Clear')"
            @mousedown.prevent
            @click="address = ''"
          >
            <Icon name="x" :size="14" />
          </button>
        </form>

        <div v-if="!(mobile && addressFocused)" class="bt-actions">
          <span ref="browserTools" class="bt-region-slot" />
          <button
            v-if="!mobile"
            type="button"
            class="btn ghost icon-only"
            :disabled="!address.trim() || savingWebsite"
            :title="tr('保存到文件库', 'Save to Library')"
            :aria-label="tr('保存到文件库', 'Save to Library')"
            @click="saveWebsite"
          >
            <Icon name="bookmark" />
          </button>
          <button
            v-if="!mobile"
            type="button"
            class="btn ghost icon-only"
            :disabled="!address.trim()"
            :title="tr('在外部浏览器打开', 'Open externally')"
            :aria-label="tr('在外部浏览器打开', 'Open externally')"
            @click="openExternal()"
          >
            <Icon name="external-link" />
          </button>
          <Menu
            :label="tr('浏览器操作', 'Browser actions')"
            :items="moreItems"
            align="end"
            @open-change="menuOpen = $event"
            @select="onMoreSelect"
          >
            <template #trigger>
              <button type="button" class="btn ghost icon-only" :aria-label="tr('更多', 'More')">
                <Icon name="ellipsis-vertical" />
              </button>
            </template>
          </Menu>
        </div>
        <span v-if="navigating" class="bt-progress" aria-hidden="true" />
      </header>

      <div v-else class="browser-empty">
        <span v-if="status === 'connecting'" role="status">{{ tr('正在连接…', 'Connecting…') }}</span>
        <button v-else class="btn" @click="connect">{{ tr('连接本机浏览器', 'Connect device browser') }}</button>
      </div>
      <p v-if="error" class="browser-err" role="alert">{{ error }}</p>
      <div v-if="status === 'ready' || pageCreated" ref="surface" class="surface">
        <PageRegion
          v-if="pageCreated && surface && open"
          :element="surface"
          :session="session"
          :name="pageTitle || tr('浏览器', 'Browser')"
          :toolbar="browserTools"
          :capture="snapshot"
          @freeze="frozen = $event"
        />
      </div>
    </section>

    <Modal
      compact
      :open="homepageDialogOpen"
      :title="tr('默认主页', 'Default homepage')"
      @close="homepageDialogOpen = false"
    >
      <form class="bt-home-form" @submit.prevent="saveHomepageDialog">
        <p class="bt-home-hint">
          {{
            tr(
              '打开侧栏浏览器或点击主页按钮时加载此网址。留空将恢复为 Google。',
              'Loaded when opening the sidebar browser or clicking Home. Leave blank for Google.',
            )
          }}
        </p>
        <input
          v-model="homepageDraft"
          class="input"
          type="url"
          data-initial-focus
          :placeholder="DEFAULT_BROWSER_HOMEPAGE"
          inputmode="url"
          autocomplete="off"
          autocapitalize="none"
          :spellcheck="false"
        />
        <p v-if="homepageDraftError" class="bt-home-err" role="alert">{{ homepageDraftError }}</p>
      </form>
      <template #footer>
        <button
          v-if="homepageDraft.trim() !== DEFAULT_BROWSER_HOMEPAGE"
          type="button"
          class="btn ghost"
          @click="resetHomepageDialog"
        >
          {{ tr('恢复默认', 'Reset') }}
        </button>
        <button type="button" class="btn ghost" @click="homepageDialogOpen = false">
          {{ tr('取消', 'Cancel') }}
        </button>
        <button type="button" class="btn primary" @click="saveHomepageDialog">
          {{ tr('保存', 'Save') }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.browser-embedded {
  flex: 1;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.browser-pane {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  min-width: 0;
}
.browser-empty {
  margin: auto;
  padding: 24px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--fg-muted);
}
.bt-home-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bt-home-hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--fg-muted);
}
.bt-home-err {
  margin: 0;
  font-size: 12.5px;
  color: var(--danger);
}
.browser-toolbar {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 42px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
.browser-toolbar :deep(.btn.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.browser-toolbar :deep(.btn.icon-only .icon) {
  width: 16px;
  height: 16px;
}
.bt-nav,
.bt-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
.bt-region-slot {
  display: inline-flex;
  align-items: center;
}
.bt-pill {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 32px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-soft, var(--bg-elevated, var(--bg)));
  transition:
    border-color var(--dur-fast),
    box-shadow var(--dur-fast);
}
@media (max-width: 899px) {
  .browser-toolbar {
    min-height: 46px;
    padding: 5px 8px;
  }
  .browser-toolbar :deep(.btn.icon-only) {
    width: 34px;
    height: 34px;
    min-height: 34px;
    border-radius: 9px;
  }
  .browser-toolbar :deep(.btn.icon-only .icon) {
    width: 17px;
    height: 17px;
  }
  .bt-pill {
    height: 36px;
  }
}
.bt-pill:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 20%, transparent);
}
.bt-pill-leading,
.bt-pill-trailing {
  flex: none;
  color: var(--fg-muted);
}
.bt-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font: 400 13px/1.35 var(--font);
}
.bt-input::placeholder {
  color: var(--fg-subtle);
}
.bt-inline-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--fg-muted);
  cursor: pointer;
}
.bt-inline-btn:hover {
  background: var(--bg-hover);
  color: var(--fg);
}
.bt-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--accent), transparent);
  background-size: 50% 100%;
  animation: bt-indeterminate 1.1s ease-in-out infinite;
}
@keyframes bt-indeterminate {
  0% {
    background-position: -60% 0;
  }
  100% {
    background-position: 160% 0;
  }
}
.surface {
  flex: 1;
  min-height: 0;
  margin: 6px;
  border-radius: var(--radius);
  overflow: hidden;
  position: relative;
}
.browser-err {
  margin: 6px 10px 0;
  color: var(--danger);
  font-size: 12.5px;
}
</style>
