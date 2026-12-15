<script setup lang="ts">
import { useMobileNavigationMotion } from './features/shell/useMobileNavigationMotion.ts';
import SessionCommandPalette from './features/sessions/SessionCommandPalette.vue';
import { useLastConversation } from './features/shell/lastConversation.ts';
import { quickSwitchOpen, rememberSessionVisit } from './features/shell/quickSwitch.ts';
import { archiveRequest, exportRequest } from './features/sessions/sessionPackages.ts';
import { busyDeletePrompts } from './features/sessions/busyDeletion.ts';
import { treeDeleteRequest } from './features/sessions/subtreeDeletion.ts';
const TreeDeleteDialog = defineAsyncComponent(() => import('./features/sessions/TreeDeleteDialog.vue'));
const BusyDeleteDialog = defineAsyncComponent(() => import('./features/sessions/BusyDeleteDialog.vue'));
const ArchiveSessionsDialog = defineAsyncComponent(() => import('./features/sessions/ArchiveSessionsDialog.vue'));
const ExportSessionsDialog = defineAsyncComponent(() => import('./features/sessions/ExportSessionsDialog.vue'));
import Modal from './ui/components/Modal.vue';
import { useMobileBackNavigation } from './features/shell/useMobileBackNavigation.ts';
import HoverHintHost from './ui/components/HoverHintHost.vue';
import { defineAsyncComponent, computed, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue';
import { TooltipProvider } from 'reka-ui';
import { useRoute, useRouter, type RouteLocationNormalizedLoaded } from 'vue-router';
import { useIsMobile } from './ui/composables/useMedia.ts';
import AttachmentPreview from './domain/media/AttachmentPreview.vue';
import ToastHost from './ui/components/ToastHost.vue';
import { resetNotifications } from './ui/toast.ts';
import ImageSidebar from './domain/media/ImageSidebar.vue';
import TouchSelection from './ui/components/TouchSelection.vue';
import ErrorDialogHost from './ui/components/ErrorDialogHost.vue';
import CachedPage from './ui/components/CachedPage.vue';
import { useProviderGate } from './domain/providers/useProviderGate.ts';
import { tr } from './core/i18n/tr.ts';
import { API_CONTRACT, pairing } from './core/api/pairing.ts';
import { refreshApp } from './ui/pwa.ts';
import { returnToPage } from './features/shell/iosNavigation.ts';
import { isIosDevice, isNativeApp } from './platform/native.ts';
import { helpOpen } from './features/shell/help.ts';
import { accountDialogOpen } from './features/account/accountDialog.ts';
import SignOutButton from './features/connection/SignOutButton.vue';
import { signOut } from './core/connection.ts';
import { showError } from './ui/errorDialog.ts';
import { closeOverlayKey } from './ui/composables/overlay.ts';
import { useDocumentVisible } from './ui/composables/useDocumentVisible.ts';
import { useCompletionSeen } from './features/sessions/useCompletionSeen.ts';
import { sync } from './core/state/syncSlice.ts';
useMobileNavigationMotion();
const ProviderSetup = defineAsyncComponent(() => import('./features/onboarding/ProviderSetup.vue'));
const ConnectView = defineAsyncComponent(() => import('./features/connection/ConnectView.vue'));
const HelpDialog = defineAsyncComponent(() => import('./features/shell/HelpDialog.vue'));
const AccountDialog = defineAsyncComponent(() => import('./features/account/AccountDialog.vue'));
// Signed out, nothing talks to a server until the sign-in page picks one. A server that wants a
// token this browser does not have shows that page too.
defineProps<{ retryConnection: () => void }>();
const admitted = computed(() => pairing.value.status === 'ready');
const connecting = computed(() => pairing.value.status === 'pending');
const signIn = computed(() => ['signed-out', 'locked'].includes(pairing.value.status));
watch(
  signIn,
  (signedOut) => {
    if (signedOut) resetNotifications();
  },
  { flush: 'sync' },
);
const connectionError = computed(() => ('error' in pairing.value ? pairing.value.error : undefined));
const switchingAccount = ref(false);
async function switchPendingAccount() {
  if (switchingAccount.value) return;
  switchingAccount.value = true;
  try {
    // Aborts the pairing generation before disconnecting. No server reply is needed.
    await signOut();
  } catch (error) {
    switchingAccount.value = false;
    showError({ title: tr('无法切换账户', 'Could not switch accounts'), error });
  }
}
const gate = useProviderGate(admitted);
const native = isNativeApp();
const editingSetup = ref(false);
const route = useRoute();
const router = useRouter();
const { resuming: resumingConversation } = useLastConversation(router);
watch(
  [admitted, () => route.params.id],
  ([ready, id]) => {
    if (ready && typeof id === 'string') rememberSessionVisit(id);
  },
  { immediate: true },
);
const isMobile = useIsMobile();
// Settings and statistics open over the page they were opened from: a window on a desktop, a page
// of their own on a phone. The page behind stays mounted, and comes back as it was when they close.
const isOverlay = (target: { meta: { section?: string } }) =>
  ['settings', 'stats', 'data'].includes(target.meta.section ?? '');
const sessionsRoute = () => router.resolve('/sessions') as unknown as RouteLocationNormalizedLoaded;
const backgroundRoute = shallowRef(isOverlay(router.currentRoute.value) ? sessionsRoute() : router.currentRoute.value);
const overlayRoute = shallowRef(isOverlay(router.currentRoute.value) ? router.currentRoute.value : undefined);
const overlayVisible = ref(!!overlayRoute.value);
let overlayExitTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => router.currentRoute.value,
  (current) => {
    if (isOverlay(current)) {
      clearTimeout(overlayExitTimer);
      overlayExitTimer = undefined;
      overlayRoute.value = current;
      overlayVisible.value = true;
      if (!backgroundRoute.value.matched.length) backgroundRoute.value = sessionsRoute();
    } else {
      backgroundRoute.value = current;
      if (overlayVisible.value) {
        clearTimeout(overlayExitTimer);
        overlayExitTimer = setTimeout(() => {
          overlayVisible.value = false;
          overlayExitTimer = undefined;
        }, 220);
      }
    }
  },
  { flush: 'sync' },
);
onBeforeUnmount(() => clearTimeout(overlayExitTimer));
// Closing a mobile page is a return, not another visit with Settings immediately behind it.
provide(closeOverlayKey, () =>
  isMobile.value || isIosDevice()
    ? returnToPage(router, backgroundRoute.value.fullPath)
    : router.push(backgroundRoute.value.fullPath),
);
const { exitRequested, confirmExit } = useMobileBackNavigation(router, isMobile, () => backgroundRoute.value.fullPath);
const overlayOpen = computed(() => isOverlay(route));
const documentVisible = useDocumentVisible();
const foregroundConversation = computed(() =>
  documentVisible.value &&
  admitted.value &&
  gate.state.value === 'ready' &&
  !resumingConversation.value &&
  !editingSetup.value &&
  route.name === 'chat' &&
  typeof route.params.id === 'string'
    ? route.params.id
    : undefined,
);
useCompletionSeen(foregroundConversation, sync.snapshotRevision);
</script>

<template>
  <TooltipProvider :delay-duration="450" :skip-delay-duration="150">
    <template v-if="!switchingAccount && (signIn || (admitted && gate.state.value === 'locked'))">
      <p v-if="connectionError" class="connection-sign-in-error load-error" role="alert">
        {{ connectionError.message }}
      </p>
      <ConnectView v-show="!isMobile || route.name !== 'settings'" @settings="router.push('/settings')" />
      <RouterView v-if="route.name === 'settings'" v-slot="{ Component }"
        ><component :is="Component" device-only
      /></RouterView>
    </template>
    <main v-else-if="!admitted" class="provider-gate-status connection-pairing-status" aria-live="polite">
      <img class="brand-mark" src="/app-icons/mark.svg" alt="" />
      <p v-if="switchingAccount" role="status">{{ tr('正在切换账户…', 'Switching accounts…') }}</p>
      <p v-else-if="connecting" role="status">{{ tr('正在连接服务器…', 'Connecting to the server…') }}</p>
      <template v-else-if="connectionError">
        <p class="load-error" role="alert">{{ connectionError.message }}</p>
        <p v-if="connectionError.kind === 'mismatch'" data-testid="connection-contract">
          {{ tr('本客户端要求协议：', 'This client requires contract:') }} {{ API_CONTRACT }} ·
          {{ tr('服务器声明：', 'Server reports:') }}
          {{ connectionError.serverContract ?? tr('未提供', 'not advertised') }}
        </p>
      </template>
      <div v-if="!switchingAccount" class="provider-gate-actions">
        <template v-if="connectionError">
          <button v-if="!native && connectionError.kind === 'mismatch'" class="btn primary" @click="refreshApp()">
            {{ tr('重新载入网页', 'Reload web app') }}
          </button>
          <button class="btn" @click="retryConnection()">{{ tr('重新校验', 'Check again') }}</button>
        </template>
        <button type="button" class="btn ghost" @click="switchPendingAccount">
          {{ tr('切换账户', 'Switch account') }}
        </button>
      </div>
    </main>
    <div v-if="admitted && gate.state.value !== 'locked'" class="connection-workspace">
      <ProviderSetup
        v-if="gate.state.value === 'required' || editingSetup"
        @editing="editingSetup = $event"
        @complete="
          async () => {
            await router.replace('/new');
            await gate.refresh();
            editingSetup = false;
          }
        "
      />
      <main
        v-else-if="gate.state.value !== 'ready' || resumingConversation"
        class="provider-gate-status"
        aria-live="polite"
      >
        <img class="brand-mark" src="/app-icons/mark.svg" alt="" />
        <p>
          {{
            gate.state.value === 'error'
              ? tr('无法读取服务配置', 'Unable to read server configuration')
              : tr('正在读取配置…', 'Loading configuration…')
          }}
        </p>
        <p v-if="gate.error.value" class="load-error" role="alert">{{ gate.error.value }}</p>
        <div class="provider-gate-actions">
          <button v-if="gate.state.value === 'error'" class="btn" @click="gate.refresh()">
            {{ tr('重试', 'Retry') }}
          </button>
          <SignOutButton button-class="btn ghost">{{ tr('切换账户', 'Switch account') }}</SignOutButton>
        </div>
      </main>
      <div v-else class="shell" :class="isMobile ? 'mobile' : 'desktop'">
        <SessionCommandPalette v-if="quickSwitchOpen" initial-scope="sessions" @close="quickSwitchOpen = false" />
        <div class="main">
          <div class="main-col">
            <RouterView
              v-if="!isOverlay(backgroundRoute)"
              :route="backgroundRoute"
              v-slot="{ Component, route: pageRoute }"
            >
              <KeepAlive :max="4">
                <CachedPage
                  v-if="Component"
                  v-show="!overlayOpen || !isMobile"
                  :key="pageRoute.matched[0].path"
                  :view="Component"
                  :route="pageRoute"
                />
              </KeepAlive>
            </RouterView>
            <RouterView v-if="overlayRoute" :route="overlayRoute" v-slot="{ Component, route: pageRoute }">
              <KeepAlive
                ><CachedPage
                  class="overlay-route-host"
                  :class="{ 'is-closing': !overlayOpen }"
                  v-if="Component && overlayVisible"
                  :key="pageRoute.meta.section"
                  :view="Component"
                  :route="pageRoute"
              /></KeepAlive>
            </RouterView>
          </div>
        </div>
        <AccountDialog v-if="!isMobile" :open="accountDialogOpen" @close="accountDialogOpen = false" />

        <AttachmentPreview />
        <TouchSelection />
      </div>
    </div>
    <HelpDialog v-if="helpOpen" @close="helpOpen = false" />
    <Modal
      v-if="exitRequested && (admitted || native)"
      compact
      content-class="exit-confirmation"
      :open="true"
      :back-layer="false"
      :title="tr('退出 Wish？', 'Leave Wish?')"
      @close="exitRequested = false"
    >
      <template #footer>
        <button class="btn" @click="exitRequested = false">{{ tr('取消', 'Cancel') }}</button>
        <button class="btn primary" @click="confirmExit">{{ tr('退出', 'Leave') }}</button>
      </template>
    </Modal>
    <TreeDeleteDialog
      v-if="admitted && treeDeleteRequest"
      :request="treeDeleteRequest"
      @close="treeDeleteRequest = null"
    />
    <BusyDeleteDialog v-if="admitted && busyDeletePrompts[0]" :prompt="busyDeletePrompts[0]" />
    <ArchiveSessionsDialog v-if="admitted && archiveRequest" :request="archiveRequest" @close="archiveRequest = null" />
    <ExportSessionsDialog v-if="admitted && exportRequest" :request="exportRequest" @close="exportRequest = null" />
    <ImageSidebar v-if="admitted" />
    <ToastHost v-if="admitted" />
    <HoverHintHost v-if="admitted" />
    <!-- Outside the shell so onboarding errors are reported too. -->
    <ErrorDialogHost v-if="admitted || signIn" />
  </TooltipProvider>
</template>

<style>
.connection-workspace {
  display: contents;
}
.connection-sign-in-error {
  position: absolute;
  z-index: 5;
  margin: 12px;
}
.provider-gate-status {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px;
  gap: 12px;
  text-align: center;
}
.provider-gate-status .brand-mark {
  display: block;
  width: 64px;
  height: auto;
  margin: 0 0 8px;
}
.provider-gate-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
@media (min-width: 900px) {
  .overlay-route-host {
    display: contents !important;
  }
}
@media (max-width: 899px) {
  .overlay-route-host {
    position: absolute;
    inset: 0;
    z-index: 30;
    background: transparent;
  }
}
.overlay-route-host.is-closing {
  pointer-events: none;
}
.modal-card.exit-confirmation {
  width: min(320px, calc(100vw - 40px));
}
</style>
