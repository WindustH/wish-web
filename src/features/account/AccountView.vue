<script setup lang="ts">
// Account status as a page of its own, opened from the phone home screen.
import { bus } from '../../core/bus.ts';
import { onActivated, onDeactivated, onMounted, onScopeDispose } from 'vue';
import { useRouter } from 'vue-router';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import RefreshStamp from '../../ui/components/RefreshStamp.vue';
import AccountStatus from './AccountStatus.vue';
import { useAccountStates } from './useAccountStates.ts';

const router = useRouter();
// Opened from within the app, go back there; opened directly, go home.
const leave = () => (window.history.state?.back ? router.back() : router.push('/sessions'));
const { rows, loading, error, checkedAt, refresh, retry, cancel } = useAccountStates();
let lastRefresh = 0;
onScopeDispose(
  bus.on('configuration.changed', () => {
    lastRefresh = 0;
  }),
);
const load = () => {
  lastRefresh = Date.now();
  void refresh();
};
onMounted(load);
onDeactivated(() => {
  if (loading.value || rows.value.some((row) => row.loading)) lastRefresh = 0;
  cancel();
});
// A kept-alive page reads again when shown after a while.
onActivated(() => {
  if (Date.now() - lastRefresh > 30_000) load();
});
</script>

<template>
  <div class="page account-page">
    <header class="page-head page-bar">
      <button class="btn ghost icon-only" :aria-label="tr('返回', 'Back')" @click="leave">
        <Icon name="arrow-left" />
      </button>
      <h1 class="page-bar-title">{{ tr('账户状态', 'Account status') }}</h1>
      <div class="account-page-actions"><RefreshStamp :at="checkedAt" :loading="loading" @refresh="load" /></div>
    </header>
    <div class="account-page-body">
      <AccountStatus :rows="rows" :loading="loading" :error="error" @retry="retry" />
    </div>
  </div>
</template>

<style scoped>
.account-page .page-head {
  flex-wrap: nowrap;
}
.account-page .page-head h1 {
  flex: 1;
  min-width: 0;
}
.account-page-actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.account-page-body {
  width: min(100%, 640px);
  margin: 0 auto;
  padding: 24px 32px 32px;
}
@media (max-width: 899px) {
  .account-page {
    background: var(--bg-sunken);
  }
  .account-page-body {
    padding: 16px 16px 24px;
  }
}
</style>
