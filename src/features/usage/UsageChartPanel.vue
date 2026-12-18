<script setup lang="ts">
import { computed, ref } from 'vue';
import { chartColor, modelColorIndex, modelKey } from './modelColors.ts';
import SelectField from '../../ui/components/SelectField.vue';
import ModelLegend from './ModelLegend.vue';
import UsageRangePicker from './UsageRangePicker.vue';
import type { RangeSelection, TotalsRange } from '../../core/usage/windows.ts';
import UsagePlot from './UsagePlot.vue';
import type { HeatData } from './chartOptions.ts';
import InfoHint from '../../ui/components/InfoHint.vue';
import { i18n } from '../../core/i18n/index.ts';
import { fmtTokens } from '../../core/util/fmt.ts';
import type { UsageChartData } from '../../core/usage/types.ts';
import { modelLabel } from '../../domain/providers/modelLabel.ts';
import { useProviderTitles } from '../../domain/providers/useProviderTitles.ts';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{
  data: UsageChartData | null;
  heat: HeatData | null;
  days: [string, number][] | null;
  loading: boolean;
  calendarLoading: boolean;
  error: string;
  calendarError: string;
  range: TotalsRange;
  shared?: boolean;
  hidden?: Set<string>;
  calendarRange: RangeSelection;
  timezone?: string;
  rangeSwitching?: boolean;
  calendarSwitching?: boolean;
}>();
const emit = defineEmits<{
  range: [value: RangeSelection];
  calendarRange: [value: RangeSelection];
  refresh: [];
  retryCalendar: [];
  calendarColumns: [value: number];
}>();
const metric = defineModel<'tps' | 'tokens'>('metric', { default: 'tps' });
const cumulativeLabel = computed(() => tr('累计 Token', 'Cumulative tokens'));
const hiddenModels = ref(new Set<string>());
function toggleModel(key: string) {
  const next = new Set(hiddenModels.value);
  next.has(key) ? next.delete(key) : next.add(key);
  hiddenModels.value = next;
}
const dailyTable = ref(false);
const numberFormat = computed(() => new Intl.NumberFormat(i18n.locale.value, { maximumFractionDigits: 2 }));
const num = (value: number) => numberFormat.value.format(value);
const providerTitle = useProviderTitles();
// Models keep one color everywhere.
// Models without usage in this window (e.g. only failed calls) have nothing to plot or toggle.
const models = computed(() =>
  (props.data?.models ?? [])
    .filter((model) => model.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .map((model) => {
      const key = modelKey(model.provider, model.model),
        colorIndex = modelColorIndex(key);
      return {
        ...model,
        key,
        colorIndex,
        color: chartColor(colorIndex),
        modelName: model.model ? modelLabel(model.model) : tr('未知模型', 'Unknown model'),
        providerName: model.provider ? providerTitle(model.provider) : tr('未知提供商', 'Unknown provider'),
      };
    })
    .map((model) => ({ ...model, label: [model.modelName, model.providerName].filter(Boolean).join(' · ') })),
);
const series = computed(() =>
  models.value
    .filter((model) => !(props.hidden ?? hiddenModels.value).has(model.key))
    .map((model) => ({
      key: model.key,
      label: model.label,
      colorIndex: model.colorIndex,
      scatter: metric.value === 'tps',
      points:
        metric.value === 'tps'
          ? model.samples.map((point) => [point.at_ms, point.tps, point.duration_ms] as [number, number | null, number])
          : model.cumulativeTokens,
    })),
);
const hasPoints = computed(() =>
  series.value.some((model) =>
    model.points.some((point) => point[1] !== null && (metric.value === 'tps' || point[1] > 0)),
  ),
);
const dailyTotal = computed(() => props.days?.reduce((total, day) => total + day[1], 0) ?? 0);
const activeDays = computed(() => props.days?.filter((day) => day[1] > 0).length ?? 0);
</script>
<template>
  <div class="usage-charts">
    <slot name="between" />
    <p v-if="range.period === 'all'" class="card usage-period-note">
      {{ tr('选择一年以内的时间范围可查看趋势曲线。', 'Select a range of up to one year to view trends.') }}
    </p>
    <section v-else class="usage-chart-card usage-performance-card">
      <header class="usage-chart-header">
        <div class="usage-metrics" :aria-label="tr('统计指标', 'Metric')">
          <SelectField
            :model-value="metric"
            segmented="always"
            :options="[
              { value: 'tps', label: tr('估算 TPS', 'Estimated TPS') },
              { value: 'tokens', label: cumulativeLabel },
            ]"
            :aria-label="tr('统计指标', 'Metric')"
            @update:model-value="metric = $event === 'tokens' ? 'tokens' : 'tps'"
          />
          <InfoHint
            :label="tr('计算方式', 'Calculation')"
            :text="
              metric === 'tokens'
                ? tr(
                    '各模型从所选时段起点的零值开始累计各时间桶内消耗的 Token，并通过单调三次埃尔米特样条（PCHIP）精确穿过每个时间桶的累计值，保持曲线光滑且单调不减。',
                    'Each model accumulates tokens across buckets from zero at the start of the selected range, plotted with monotonic cubic Hermite interpolation (PCHIP) that passes through every bucket total smoothly without overshoot.',
                  )
                : tr(
                    '每个流式请求每秒采样一次，按收到的正文、明文思考和工具参数的 UTF-8 字节数 ÷ 4 估算 Token，再除以实际采样时长。包含请求等待和停顿；结束或打断时保留不足一秒的末点。散点按当前时间范围内各模型的均值 ±2σ 逐轮过滤异常值，每轮重新计算，最多 8 轮，仅影响绘图，不改变汇总 TPS 或用量统计。',
                    'Each streaming request is sampled every second. Tokens are estimated as received UTF-8 bytes / 4 for text, plaintext reasoning and tool arguments, divided by the actual interval. Includes waiting and stalls, with a partial final interval on completion or interruption. Scatter points outside each model’s mean ±2σ in the selected range are iteratively hidden, recalculating after each pass (up to 8 passes). Aggregate TPS and usage are unchanged.',
                  )
            "
          />
        </div>
        <div v-if="!shared" class="usage-range">
          <UsageRangePicker :model-value="range" @update:model-value="emit('range', $event)" />
        </div>
      </header>
      <div v-if="error" class="load-error" role="alert">
        {{ error }} <button class="btn ghost sm" @click="emit('refresh')">{{ i18n.t('common.retry') }}</button>
      </div>
      <div v-if="loading && !data" class="usage-empty" role="status">{{ tr('正在读取用量…', 'Loading usage…') }}</div>
      <template v-if="data">
        <ModelLegend v-if="models.length && !shared" :count="models.length" :label="tr('模型图例', 'Model legend')">
          <button
            v-for="model in models"
            :key="model.key"
            type="button"
            class="usage-model"
            :aria-pressed="!hiddenModels.has(model.key)"
            @click="toggleModel(model.key)"
          >
            <span class="usage-dot" :style="{ background: model.color }" /><span class="usage-model-name"
              >{{ model.modelName }}<small>{{ model.providerName }}</small></span
            >
            <strong
              >{{ metric === 'tokens' ? fmtTokens(model.tokens) : model.tps == null ? '—' : num(model.tps)
              }}<small>{{ metric === 'tokens' ? 'Token' : 'Token/s' }}</small></strong
            >
          </button>
        </ModelLegend>
        <Transition name="usage-swap">
          <UsagePlot
            v-if="hasPoints"
            :series="series"
            :refreshing="rangeSwitching"
            :unit="metric === 'tps' ? 'Token/s' : 'Token'"
            :cumulative-label="metric === 'tokens' ? cumulativeLabel : undefined"
            :aria-busy="rangeSwitching || undefined"
            :label="
              metric === 'tps'
                ? tr('每秒估算 TPS 散点图', 'Per-second estimated TPS scatter plot')
                : tr(
                    '各模型累计 Token 用量，从所选时段起点的零值开始。',
                    'Cumulative token usage by model, starting at zero at the beginning of the selected range.',
                  )
            "
          />
          <div v-else class="usage-empty">
            {{
              !series.length && models.length
                ? tr('请选择要显示的模型。', 'Select a model to display.')
                : metric === 'tps'
                  ? tr('这段时间还没有有效的 TPS 采样。', 'No valid TPS samples in this period.')
                  : tr('这段时间没有用量记录。', 'No usage recorded in this period.')
            }}
          </div>
        </Transition>
        <footer v-if="metric === 'tokens'" class="usage-chart-meta">
          <span>{{ tr('包含失败请求已报告的用量', 'Includes reported usage from failed requests') }}</span>
        </footer>
      </template>
    </section>
    <section class="usage-chart-card">
      <div v-if="calendarError" class="load-error" role="alert">
        {{ calendarError
        }}<button class="btn ghost sm" @click="emit('retryCalendar')">{{ i18n.t('common.retry') }}</button>
      </div>
      <div v-if="calendarLoading && !days" class="usage-empty" role="status">
        {{ tr('正在读取用量…', 'Loading usage…') }}
      </div>
      <template v-if="days">
        <div class="usage-calendar-summary">
          <div class="calendar-summary-text">
            <span class="calendar-total"
              ><strong>{{ fmtTokens(dailyTotal) }}</strong> Token</span
            >
            <span class="calendar-days">{{ tr(`${activeDays} 天有用量记录`, `${activeDays} days with usage`) }}</span>
          </div>
          <UsageRangePicker :model-value="calendarRange" @update:model-value="emit('calendarRange', $event)" />
        </div>
        <UsagePlot
          v-if="heat"
          :heat="heat"
          :refreshing="calendarSwitching"
          @columns="emit('calendarColumns', $event)"
          :label="
            tr(
              `所选日期共消耗 ${fmtTokens(dailyTotal)} Token，${activeDays} 天有用量记录。`,
              `${fmtTokens(dailyTotal)} tokens over ${activeDays} active days in the selected range.`,
            )
          "
        />
        <footer class="usage-chart-meta usage-calendar-meta">
          <span class="usage-calendar-meta-info"
            ><span>{{ timezone }}</span
            ><button class="btn ghost sm" :aria-expanded="dailyTable" @click="dailyTable = !dailyTable">
              {{ tr('每日数据', 'Daily data') }}
            </button></span
          >
          <div
            class="usage-heat-legend"
            :title="
              tr(
                '按所选范围内非零用量的排名分色；灰色表示零用量。',
                'Colors rank nonzero usage in this range. Gray means no usage.',
              )
            "
          >
            <span>{{ tr('区间排名', 'Range rank') }}</span>
            <span>{{ tr('少', 'Less') }}</span><i
              v-for="index in [0, 1, 2, 3, 4]"
              :key="index"
              :style="{ background: `var(--heat-${index})` }"
            /><span>{{ tr('多', 'More') }}</span>
          </div>
        </footer>
        <div v-if="dailyTable" class="usage-data-table">
          <table class="table">
            <thead>
              <tr>
                <th>{{ tr('日期', 'Date') }}</th>
                <th>Token</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="day in days.filter((day) => day[1] > 0).reverse()" :key="day[0]">
                <td>{{ day[0] }}</td>
                <td :title="num(day[1])">{{ fmtTokens(day[1]) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <UsageRangePicker v-if="!days" :model-value="calendarRange" @update:model-value="emit('calendarRange', $event)" />
    </section>
  </div>
</template>
<style scoped>
.usage-charts {
  display: grid;
  gap: 18px;
  min-width: 0;
  margin-block: 12px 24px;
}
.usage-charts :deep(.usage-picker) {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.usage-charts :deep(.usage-picker .control-select) {
  flex: 1 1 auto;
  width: auto;
  min-width: 0;
  max-width: min(260px, 100%);
  min-height: 32px;
  padding: 4px 10px;
  font-size: 12px;
}
.usage-charts :deep(.usage-picker:not(.custom-range)) {
  width: 132px;
}
@media (max-width: 599px) {
  .usage-charts :deep(.usage-picker:not(.custom-range)) {
    width: 112px;
  }
}
.usage-chart-card {
  container-type: inline-size;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-raised);
}
.usage-chart-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px 16px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.usage-chart-header h3 {
  margin: 0;
  font: 600 14px/1.5 var(--font);
}
.usage-metrics,
.usage-range {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  max-width: 100%;
}
.usage-range {
  flex-wrap: wrap;
  gap: 6px;
}
.usage-metrics :deep(.choice-capsule) {
  min-width: 0;
}
.usage-metrics :deep(.choice-capsule > button) {
  flex: 1 1 auto;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
@container (max-width: 20rem) {
  .usage-metrics :deep(.choice-capsule > button) {
    padding-inline: 6px;
  }
}
.usage-metrics .btn,
.usage-range .btn {
  white-space: nowrap;
}
.btn[aria-pressed='true'] {
  background: var(--bg-active);
  color: var(--fg);
}
.usage-model {
  min-width: 0;
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  line-height: 1.35;
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  color: var(--fg);
  text-align: left;
}

.usage-model {
  cursor: pointer;
}
@media (hover: hover) {
  .usage-model:hover {
    background: var(--bg-hover);
  }
}
.usage-model[aria-pressed='false'] {
  opacity: 0.45;
}
.usage-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}
.usage-model-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  overflow-wrap: anywhere;
}
.usage-model small {
  display: block;
  font-size: 10px;
  font-weight: 400;
  color: var(--fg-subtle);
}
.usage-model strong {
  flex: none;
  margin-left: auto;
  padding-left: 6px;
  text-align: right;
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.usage-model strong small {
  display: inline;
  margin-left: 4px;
  font-size: 9px;
}
.usage-performance-card :deep(.usage-canvas) {
  height: 210px;
}
/* Phones: one compact row per model, provider and unit inline. */
@media (max-width: 599px) {
  .usage-model {
    padding: 6px;
  }
  .usage-model-name small,
  .usage-model strong small {
    display: inline;
    margin-left: 6px;
  }
  .usage-model strong {
    font-size: 14px;
  }
}
.load-error {
  padding: 10px 12px;
  margin-block: 8px;
  border: 1px solid var(--err-border);
  border-radius: 6px;
  background: var(--err-bg);
  color: var(--err);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.usage-period-note {
  margin: 0;
  padding: 14px 16px;
  color: var(--fg-subtle);
}
.usage-empty {
  min-height: 160px;
  display: grid;
  place-items: center;
  text-align: center;
  color: var(--fg-subtle);
  font-size: 13px;
}
.usage-chart-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
  color: var(--fg-subtle);
  font-size: 11px;
}
.usage-chart-meta.align-end {
  justify-content: flex-end;
}
.usage-calendar-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--fg-subtle);
}
.calendar-summary-text {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  align-items: baseline;
}
.calendar-total {
  white-space: nowrap;
}
@container (max-width: 25rem) {
  .calendar-summary-text {
    flex-direction: column;
    align-items: start;
  }
  .usage-calendar-meta {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px;
  }
  .usage-calendar-meta .usage-calendar-meta-info {
    display: contents;
  }
  .usage-calendar-meta-info > .btn {
    grid-column: 2;
    grid-row: 1;
  }
  .usage-heat-legend {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
.usage-calendar-summary strong {
  font-size: 21px;
  color: var(--fg);
  font-weight: 600;
}
.usage-calendar-meta-info {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.usage-heat-legend {
  display: flex;
  align-items: center;
  gap: 4px;
}
.usage-heat-legend i {
  width: 11px;
  height: 11px;
  border-radius: 2px;
}
.usage-swap-enter-active,
.usage-swap-leave-active {
  transition: opacity 0.15s ease;
}
.usage-swap-enter-from,
.usage-swap-leave-to {
  opacity: 0;
}
.usage-data-table {
  max-height: 260px;
  overflow: auto;
  font-size: 12px;
}
.usage-data-table table {
  width: 100%;
  white-space: nowrap;
}
@media (max-width: 599px) {
  .usage-chart-card {
    padding: 12px;
  }
  .usage-chart-header {
    gap: 8px;
  }
  .usage-chart-meta {
    font-size: 10px;
  }
}
.usage-data-table th {
  position: sticky;
  top: 0;
  background: var(--bg-raised);
}
</style>
