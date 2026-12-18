<script setup lang="ts">
import { computed, ref } from 'vue';
import type { AccountQuotaSeries } from '../../core/api/types.ts';
import { intlLocale, tr } from '../../core/i18n/tr.ts';
import { fmtDateTime } from '../../core/util/fmt.ts';
import { useProviderTitles } from '../../domain/providers/useProviderTitles.ts';
import SelectField from '../../ui/components/SelectField.vue';
import { quotaTitle } from '../account/accountState.ts';
import UsagePlot from '../usage/UsagePlot.vue';
import { chartColor } from '../usage/modelColors.ts';

const props = defineProps<{ readings: AccountQuotaSeries[]; switching: boolean }>();
const providerTitle = useProviderTitles();
const selected = ref('');
const hidden = ref(new Set<string>());
const title = computed(() => tr('账户额度', 'Account quota'));
function meterTitle(m: AccountQuotaSeries) {
  if (m.kind === 'balance')
    return m.meter === 'available' ? tr('可用余额', 'Available balance') : tr('总余额', 'Total balance');
  const { name, unit, duration, period, protocol } = m.label;
  return quotaTitle({ id: m.meter, name, unit, window: { duration, unit: period } }, protocol);
}
// Compare windows of one account, never a balance with a percentage or one currency with another.
const groups = computed(() => {
  const byUnit = new Map<string, AccountQuotaSeries[]>();
  for (const row of props.readings) {
    if (!row.points.length) continue;
    // A Codex reply can advertise an unused secondary slot as 0 minutes, 0% spent.
    // Don't discard a real window merely because it's full or has a single reading.
    if (
      row.meter === 'secondary' &&
      row.kind === 'percent' &&
      row.label.protocol === 'OpenAiCodexQuotaHeaders' &&
      row.label.duration === 0 &&
      row.points.every(([, remaining]) => remaining === 100)
    )
      continue;
    const key = JSON.stringify([row.provider, row.account, row.kind, row.unit]);
    const list = byUnit.get(key) ?? [];
    list.push(row);
    byUnit.set(key, list);
  }
  return [...byUnit].map(([value, rows]) => {
    const first = rows[0]!;
    const service = providerTitle(first.provider) || first.provider;
    const name = first.account_name || first.account;
    const subject = name && name !== service ? `${name} · ${service}` : service;
    const label = first.kind === 'percent' ? subject : `${subject} · ${first.unit}`;
    return { value, label, unit: first.unit, percent: first.kind === 'percent', rows };
  });
});
const current = computed(() => groups.value.find((g) => g.value === selected.value) ?? groups.value[0]);
const curves = computed(() => {
  const group = current.value;
  if (!group) return [];
  const rows = [...group.rows].sort((a, b) => a.meter.localeCompare(b.meter));
  const labels = rows.map(meterTitle);
  return rows.map((m, colorIndex) => {
    const name = labels[colorIndex]!;
    const label = labels.indexOf(name) === labels.lastIndexOf(name) ? name : `${name} · ${m.label.name || m.meter}`;
    const [at, latest] = m.points.at(-1)!;
    const amount = new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 4 }).format(latest);
    return {
      label,
      key: JSON.stringify([group.value, m.meter]),
      points: m.points,
      colorIndex,
      at,
      count: m.count,
      latest: group.percent ? `${amount}%` : `${amount} ${group.unit}`,
    };
  });
});
const visible = computed(() => curves.value.filter((m) => !hidden.value.has(m.key)));
function toggle(key: string) {
  if (!hidden.value.delete(key)) hidden.value.add(key);
}
const summary = computed(() =>
  [title.value, current.value?.label, ...visible.value.map((m) => `${m.label} ${m.latest}`)].join(' · '),
);
</script>
<template>
  <section class="card quota-history" :class="{ switching }">
    <header>
      <h3>{{ title }}</h3>
      <template v-if="current">
        <div v-if="groups.length > 1" class="usage-picker">
          <SelectField
            :model-value="current.value"
            :options="groups"
            :aria-label="tr('账户与单位', 'Account and unit')"
            @update:model-value="selected = $event"
          />
        </div>
        <span v-else class="quota-account">{{ current.label }}</span>
      </template>
    </header>
    <p v-if="!current">
      {{
        tr(
          '这段时间没有额度记录。刷新账户状态后，有效读数会保存在这里。',
          'No readings in this period. Refresh account status to record available quotas.',
        )
      }}
    </p>
    <template v-else>
      <div class="quota-legend">
        <button
          v-for="m in curves"
          :key="m.key"
          type="button"
          :aria-pressed="!hidden.has(m.key)"
          @click="toggle(m.key)"
        >
          <i :style="{ background: chartColor(m.colorIndex) }" /><span>{{ m.label }}</span
          ><strong>{{ m.latest }}</strong>
          <small
            >{{ fmtDateTime(m.at) }} ·
            {{
              tr(`${m.count.toLocaleString(intlLocale())} 次读数`, `${m.count.toLocaleString(intlLocale())} readings`)
            }}</small
          >
        </button>
      </div>
      <UsagePlot
        v-if="visible.length"
        :key="current.value"
        :series="visible"
        :gauge="current.percent ? 'percent' : 'amount'"
        :unit="current.unit"
        :label="summary"
      />
      <p v-else>{{ tr('选择上方额度以显示曲线。', 'Select a meter above to show its history.') }}</p>
    </template>
  </section>
</template>
<style scoped>
.quota-history {
  min-width: 0;
  padding: 14px 16px;
  transition: opacity var(--dur-fast);
}
.quota-history.switching {
  opacity: 0.6;
}
header,
.quota-legend {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
}
header {
  flex-wrap: nowrap;
  justify-content: space-between;
}
h3 {
  flex: none;
  margin: 0;
  font: 600 14px/1.4 var(--font);
}
.quota-account,
p {
  color: var(--fg-subtle);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.quota-legend {
  margin-top: 12px;
  max-height: 180px;
  overflow: auto;
}
.quota-legend button {
  display: grid;
  align-items: center;
  grid-template-columns: 8px minmax(0, 1fr) auto;
  gap: 2px 8px;
  min-width: 0;
  padding: 5px 4px;
  border: 0;
  background: none;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  color: var(--fg);
  text-align: left;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.quota-legend button[aria-pressed='false'] {
  opacity: 0.45;
}
i {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
strong {
  font-size: 15px;
}
small {
  grid-column: 2/-1;
  color: var(--fg-subtle);
  font-size: 11px;
}
@media (max-width: 899px) {
  .quota-history {
    border: 0;
    border-radius: 18px;
    background: var(--bg-group);
  }
}
@media (max-width: 599px) {
  .quota-history {
    padding: 16px 12px;
  }
}
</style>
