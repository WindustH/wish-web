<script setup lang="ts">
import { computed, onScopeDispose, watch } from 'vue';
import { bus } from '../../core/bus.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { tr } from '../../core/i18n/tr.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { fmtDateTime } from '../../core/util/fmt.ts';
import ProviderIcon from '../../domain/providers/ProviderIcon.vue';
import Icon from '../../ui/components/Icon.vue';
import { useDocumentVisible } from '../../ui/composables/useDocumentVisible.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { firstReading } from './accountDisplay.ts';
import { SIDEBAR_TTL, useAccountStates } from './useAccountStates.ts';

const { rows, refresh, loading, cancel } = useAccountStates(true);
const reading = computed(() => firstReading(rows.value));
const visible = useDocumentVisible();
const active = usePageActivity();
const shown = computed(() => visible.value && active.value && !prefs.sessionListCollapsed.value);
let lastCheck = 0;
function update() {
  if (!shown.value || loading.value || Date.now() - lastCheck < SIDEBAR_TTL) return;
  lastCheck = Date.now();
  void refresh();
}
function invalidate() {
  lastCheck = 0;
  cancel();
  update();
}
// Do not poll an idle sidebar. Reuse readings across turns and revisit on return.
watch(getConnectionScope, invalidate);
watch(
  shown,
  (show) => {
    if (show) update();
    else if (loading.value) {
      lastCheck = 0;
      cancel();
    }
  },
  { immediate: true },
);
onScopeDispose(bus.on('configuration.changed', invalidate));
onScopeDispose(bus.on('session.run_settled', update));
window.addEventListener('focus', update);
onScopeDispose(() => window.removeEventListener('focus', update));
const hint = computed(() => {
  const r = reading.value;
  if (!r) return '';
  return [
    r.name,
    ...(r.bars.length ? r.bars.map((b) => `${b.title}: ${b.remaining}%`) : [r.amount]),
    r.checkedAt && fmtDateTime(r.checkedAt),
  ]
    .filter(Boolean)
    .join('\n');
});
</script>

<template>
  <span v-if="reading" class="account-mini" :title="hint">
    <ProviderIcon :brand="reading.brand ?? undefined" fallback="account" />
    <span class="mini-name">{{ reading.name }}</span>
    <span v-if="reading.bars.length" class="mini-meters">
      <span class="visually-hidden">{{ tr('剩余额度', 'Remaining quota') }}</span>
      <span v-for="(bar, index) in reading.bars" :key="index" class="mini-row" :class="bar.level">
        <span>{{ bar.label }}</span>
        <i aria-hidden="true"><i :style="{ width: `${bar.remaining}%` }" /></i>
        <b>{{ bar.remaining }}%</b>
      </span>
    </span>
    <b v-else class="mini-amount">{{ reading.amount }}</b>
  </span>
  <span v-else class="account-mini"
    ><Icon name="settings" :size="17" /><span class="mini-name">{{
      tr('账户与设置', 'Account & settings')
    }}</span></span
  >
</template>

<style scoped>
.account-mini {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
  container-type: inline-size;
  font-variant-numeric: tabular-nums;
}
.account-mini :deep(.provider-icon),
.account-mini :deep(.provider-icon-fallback) {
  width: 17px;
  height: 17px;
}
.mini-name,
.mini-row > span,
.mini-amount {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.mini-name {
  flex: 1;
  font-size: 13px;
}
.mini-meters {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  width: clamp(102px, 55%, 150px);
  gap: 3px;
  font-size: 11px;
  line-height: 1.25;
}
.mini-row {
  --level: var(--ok);
  display: grid;
  align-items: center;
  grid-template-columns: minmax(0, 1fr) minmax(24px, 1.3fr) 3em;
  gap: 4px;
  color: var(--fg-muted);
}
.mini-row.mid {
  --level: var(--warn);
}
.mini-row.high {
  --level: var(--err);
}
.mini-row b {
  text-align: right;
  color: var(--fg);
  font-weight: 500;
}
.mini-row > i {
  height: 4px;
  background: var(--line);
  border-radius: 2px;
}
.mini-row > i > i {
  display: block;
  height: 100%;
  background: var(--level);
  border-radius: inherit;
}
.mini-amount {
  max-width: 60%;
  font-size: 13px;
  font-weight: 500;
}
@container (max-width: 174px) {
  .mini-meters {
    width: 78px;
  }
  .mini-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .mini-row > i {
    display: none;
  }
}
</style>
