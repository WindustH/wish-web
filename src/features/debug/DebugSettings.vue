<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui';
import { activityEnabled, activityCount, setActivityEnabled } from '../../domain/diagnostics/activityStore.ts';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import Icon from '../../ui/components/Icon.vue';
// Local diagnostic tools and previews.
import { computed, defineAsyncComponent, ref } from 'vue';
import Modal from '../../ui/components/Modal.vue';
import { cfg } from '../../core/config.ts';
import { useMedia } from '../../ui/composables/useMedia.ts';
import { tr } from '../../core/i18n/tr.ts';
import SettingsLink from '../../domain/settings/SettingsLink.vue';
import SettingsGroup from '../../domain/settings/SettingsGroup.vue';
import { stalls } from '../../domain/diagnostics/scrollStalls.ts';

defineProps<{ deviceOnly?: boolean }>();
const ConnectionDiagnostics = defineAsyncComponent(() => import('../selftest/ConnectionDiagnostics.vue'));
const ActivityLogPanel = defineAsyncComponent(() => import('./ActivityLogPanel.vue'));
const StylePreview = defineAsyncComponent(() => import('./StylePreview.vue'));
const ScrollStallsPanel = defineAsyncComponent(() => import('./ScrollStallsPanel.vue'));
type DebugWindow = 'activity' | 'styles' | 'scroll' | 'diagnostics' | 'icons';
const preview = ref<DebugWindow | null>(null);
const windowTitles = computed(() => ({
  activity: tr('用户行为日志', 'User activity log'),
  styles: tr('样式预览', 'Style preview'),
  scroll: tr('卡死记录', 'Stall records'),
  diagnostics: tr('连接诊断', 'Connection diagnostics'),
  icons: tr('图标库', 'Icon library'),
}));
const previewTitle = computed(() => (preview.value ? windowTitles.value[preview.value] : ''));
// Every icon of Wish's own set, for looking them over together.
const IconGallery = defineAsyncComponent(() => import('./IconGallery.vue'));
const desktop = useMedia(`(min-width: ${cfg.breakpoints.desktop}px)`);
const onboarding = ref(false);
const ProviderSetup = defineAsyncComponent(() => import('../onboarding/ProviderSetup.vue'));
const previewLinks = computed(
  () =>
    [
      { key: 'styles', icon: 'appearance', title: windowTitles.value.styles },
      {
        key: 'onboarding',
        icon: 'sparkles',
        title: tr('首次使用引导', 'First-run setup'),
      },
      { key: 'icons', icon: 'shapes', title: windowTitles.value.icons },
    ] as const,
);
</script>

<template>
  <div class="debug-settings">
    <SettingsGroup :title="tr('诊断与记录', 'Diagnostics & recording')" :scope="tr('仅此设备', 'This device')">
      <div id="settings-debug-activity" data-setting="activity">
        <div class="set-row inline toggle-row">
          <div class="set-label">
            <span
              ><label for="activity-debug-enabled">{{ tr('调试模式', 'Debug mode') }}</label></span
            >
            <small>
              {{
                activityEnabled
                  ? tr('正在记录本标签页的操作', 'Recording activity in this tab')
                  : tr('开启后记录操作，帮助排查异常', 'Record activity to help investigate issues')
              }}
            </small>
          </div>
          <SwitchRoot
            id="activity-debug-enabled"
            class="cfg-switch"
            :model-value="activityEnabled"
            @update:model-value="setActivityEnabled"
            ><SwitchThumb class="cfg-switch-thumb"
          /></SwitchRoot>
        </div>
        <SettingsLink
          aria-haspopup="dialog"
          icon="history-read"
          :title="tr('用户行为日志', 'Activity log')"
          :hint="tr('查看操作记录，导出用于排查', 'Review and export recorded activity')"
          :summary="String(activityCount)"
          @click="preview = 'activity'"
        />
      </div>
      <div id="settings-debug-scroll" data-setting="scroll" class="debug-divided">
        <SettingsLink
          aria-haspopup="dialog"
          icon="triangle-alert"
          :title="tr('卡死记录', 'Stall records')"
          :hint="tr('查看点击或滚动无响应时的页面状态', 'Page state when a tap or scroll did not respond')"
          :summary="String(stalls.length)"
          @click="preview = 'scroll'"
        />
      </div>
      <div id="settings-debug-diagnostics" data-setting="diagnostics" class="debug-divided">
        <SettingsLink
          aria-haspopup="dialog"
          icon="diagnostics"
          :title="tr('连接诊断', 'Connection diagnostics')"
          :hint="tr('检查服务连接与浏览器环境', 'Check the service connection and browser environment')"
          @click="preview = 'diagnostics'"
        />
      </div>
      <template #after
        ><p class="debug-footnote">
          {{
            tr(
              '日志仅保存在本设备，不记录消息正文和附件内容。',
              'Logs stay on this device and exclude message and attachment contents.',
            )
          }}
        </p></template
      >
    </SettingsGroup>
    <SettingsGroup class="debug-preview-links" :title="tr('界面预览', 'Interface previews')">
      <template v-for="link in previewLinks" :key="link.key">
        <div
          v-if="link.key !== 'onboarding' || !deviceOnly"
          :id="'settings-debug-' + link.key"
          :data-setting="link.key"
          class="preview-link"
        >
          <SettingsLink
            class="settings-page-link"
            :title="link.title"
            :icon="link.icon"
            :aria-haspopup="link.key === 'onboarding' ? 'dialog' : undefined"
            @click="link.key === 'onboarding' ? (onboarding = true) : (preview = link.key)"
          />
        </div>
      </template>
    </SettingsGroup>
    <Modal
      :open="onboarding"
      :title="tr('首次使用引导预览', 'First-run setup preview')"
      content-class="setup-preview-window"
      @close="onboarding = false"
    >
      <ProviderSetup preview @complete="onboarding = false" />
    </Modal>
    <SettingsPage
      v-if="preview"
      :open="true"
      :page="!desktop"
      compact
      wide
      content-class="debug-detail-window"
      :title="previewTitle"
      @close="preview = null"
    >
      <template #compact-heading
        ><div class="dialog-topline">
          <h2>{{ previewTitle }}</h2>
          <div class="dialog-toolbar">
            <button class="btn ghost icon-only" :aria-label="tr('关闭', 'Close')" @click="preview = null">
              <Icon name="x" />
            </button>
          </div></div
      ></template>
      <StylePreview v-if="preview === 'styles'" />
      <ActivityLogPanel v-else-if="preview === 'activity'" />
      <ScrollStallsPanel v-else-if="preview === 'scroll'" />
      <ConnectionDiagnostics v-else-if="preview === 'diagnostics'" :device-only="deviceOnly" />
      <IconGallery v-else />
    </SettingsPage>
  </div>
</template>

<style scoped>
.preview-link + .preview-link,
.debug-divided {
  border-top: 1px solid var(--line);
}
.debug-footnote {
  margin: 10px 4px 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--fg-subtle);
}

:global(.debug-detail-window.compact .modal-body) {
  padding: 14px 16px 16px;
}
</style>
