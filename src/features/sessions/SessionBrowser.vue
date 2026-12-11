<script setup lang="ts">
import type { SessionPanel } from './sidebarViews.ts';
import { computed, onActivated, onDeactivated, ref, useTemplateRef, watch } from 'vue';
import { createWebsite, sessionSetTools } from '../../core/api/endpoints.ts';
import { chat } from '../../core/state/chatSlice.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { toast } from '../../ui/toast.ts';
import Icon from '../../ui/components/Icon.vue';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import PageRegion from '../../domain/media/PageRegion.vue';
import { useSessionBrowser } from './useSessionBrowser.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useSurfaceOcclusion } from '../../ui/composables/useSurfaceOcclusion.ts';

const props = withDefaults(
  defineProps<{
    session: string;
    mobile: boolean;
    enabled: boolean;
    open: boolean;
    embedded?: boolean;
    occludedByHost?: boolean;
    initialUrl?: string;
  }>(),
  { embedded: false, occludedByHost: false },
);

const emit = defineEmits<{
  close: [];
  navigate: [view: SessionPanel];
  pageInfo: [info: { title: string; url: string }];
}>();

const menuOpen = ref(false);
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
    !props.occludedByHost &&
    !occluded.value &&
    !frozen.value,
);

watch([pageTitle, address], ([title, url]) => {
  emit('pageInfo', { title, url });
});

watch(
  [() => props.initialUrl, status, () => props.open],
  ([url, st, open]) => {
    if (!url || !open || st !== 'ready') return;
    if (address.value !== url) {
      address.value = url;
      void openAddress(url);
    }
  },
  { immediate: true },
);

const enabling = ref(false);
async function enableBrowser() {
  const id = props.session;
  enabling.value = true;
  error.value = '';
  try {
    chat.adoptSnapshot(id, await sessionSetTools(id, { browser: true }));
  } catch (e) {
    error.value = String(e instanceof Error ? e.message : e);
  } finally {
    enabling.value = false;
  }
}

function openExternal() {
  const url = address.value.trim();
  if (!url) return;
  window.open(url.includes('://') ? url : `https://${url}`, '_blank', 'noopener,noreferrer');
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

const moreItems = computed<MenuItem[]>(() => [
  ...(props.mobile
    ? [{ key: 'forward', icon: 'chevron-right', label: tr('前进', 'Forward'), disabled: !pageCreated.value }]
    : []),
  {
    key: 'save-website',
    icon: 'bookmark',
    label: tr('保存到文件库', 'Save to Library'),
    disabled: !address.value.trim() || savingWebsite.value,
  },
  {
    key: 'external',
    icon: 'external-link',
    label: tr('在外部浏览器打开', 'Open externally'),
    disabled: !address.value.trim(),
  },
]);

function onMoreSelect(key: string) {
  if (key === 'forward') void goForward();
  else if (key === 'save-website') void saveWebsite();
  else if (key === 'external') openExternal();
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
          {{ tr('为此会话启用浏览器', 'Enable browser for this session') }}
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
            @click="openExternal"
          >
            <Icon name="external-link" />
          </button>
          <Menu
            v-if="mobile"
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
  color: var(--fg-muted);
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
  transition: border-color var(--dur-fast), box-shadow var(--dur-fast);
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
