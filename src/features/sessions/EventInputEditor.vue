<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { automation } from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import SettingsGroup from '../../domain/settings/SettingsGroup.vue';
import SelectField from '../../ui/components/SelectField.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';

type Presentation = {
  format: string;
  template: string;
  scope: string;
  keep: number | null;
  merge_ms: number;
  group_by: string;
  queue_busy: boolean;
};
const props = defineProps<{
  session: string;
  subscription: {
    id: string;
    kind: string;
    name: string;
    mode: string;
    instruction?: string;
    model_fields?: string[];
    presentation?: Presentation;
  };
}>();
const sub = props.subscription;
const options = ref<Presentation>({
  format: 'compact',
  template: '',
  scope: 'run',
  keep: null,
  merge_ms: 0,
  group_by: '',
  queue_busy: false,
  ...sub.presentation,
});
const instruction = ref(sub.instruction || '');
const fields = ref(sub.model_fields?.join(', ') || '');
const fieldsMode = computed(() => ['compact', 'json'].includes(options.value.format));
const keep = ref(
  options.value.keep == null
    ? 'always'
    : options.value.keep === 0
      ? 'run'
      : options.value.keep === 1
        ? 'latest'
        : 'recent',
);
const recent = ref(options.value.keep || 10);
const sample = ref(sub.kind === 'timer.fired' ? '{"scheduled_at":1800000000}' : '{"text":"Hello"}');
const preview = ref<{ text: string; temporary: string; estimated_tokens: number; event: unknown }>();
const error = ref('');
const loading = ref(false);
let revision = 0;
watch(
  [options, fields, keep, recent, instruction, sample],
  () => {
    preview.value = undefined;
    error.value = '';
    revision++;
  },
  { deep: true },
);
function changes() {
  const o = options.value;
  const keys = fieldsMode.value ? [...new Set(fields.value.split(/[,，\s]+/u).filter(Boolean))] : [];
  if (keys.length > 16 || keys.some((k) => !/^(?:id|time|type|source|data(?:\.[\p{L}\p{N}_-]+)?)$/u.test(k)))
    throw Error(tr('最多 16 个字段，请检查字段名。', 'Check field names. Up to 16 fields.'));
  const count = keep.value === 'always' ? null : keep.value === 'latest' ? 1 : keep.value === 'run' ? 0 : recent.value;
  if (
    count !== null &&
    (!Number.isInteger(count) || count < 0 || count > 1000 || (keep.value === 'recent' && count === 0))
  )
    throw Error(tr('最近条数须为 1–1000。', 'Keep 1–1000 events.'));
  if (!Number.isInteger(o.merge_ms) || o.merge_ms < 0 || o.merge_ms > 30000)
    throw Error(tr('合并窗口须为 0–30000 毫秒。', 'Use a merge window of 0–30000 ms.'));
  if (o.merge_ms && sub.kind === 'external.received' && !o.group_by.trim())
    throw Error(tr('请指定区分聊天的可信字段。', 'Specify a trusted conversation key.'));
  return {
    id: sub.id,
    model_fields: keys,
    ...(sub.presentation
      ? {
          instruction: instruction.value,
          presentation: {
            ...o,
            keep: count,
            template: o.format === 'template' ? o.template : '',
            group_by: o.merge_ms ? o.group_by.trim() : '',
          },
        }
      : {}),
  };
}
async function inspect() {
  const seq = revision;
  loading.value = true;
  error.value = '';
  try {
    const data = JSON.parse(sample.value);
    const result = await automation(props.session, { action: 'preview', ...changes(), data });
    if (seq === revision) preview.value = result;
  } catch (e) {
    if (seq === revision)
      error.value = e instanceof SyntaxError ? tr('请填写 JSON 对象。', 'Use a JSON object.') : String(e);
  } finally {
    loading.value = false;
  }
}
defineExpose({ changes });
</script>
<template>
  <SettingsGroup
    :title="sub.name"
    :note="
      tr(
        '仅影响后续模型输入，不修改历史和完整事件。',
        'Only future inputs change. Full events and history remain available.',
      )
    "
  >
    <div class="form">
      <template v-if="sub.presentation">
        <span>{{ tr('展示方式', 'Format') }}</span>
        <SelectField
          v-model="options.format"
          :aria-label="tr('展示方式', 'Format')"
          :options="[
            { value: 'compact', label: tr('精简', 'Compact') },
            { value: 'template', label: tr('自定义模板', 'Template') },
            { value: 'json', label: tr('指定字段 JSON', 'Selected JSON') },
            { value: 'raw', label: tr('完整事件 JSON', 'Full event JSON') },
          ]"
        />
      </template>
      <template v-if="fieldsMode">
        <label
          >{{ tr('模型字段', 'Model fields')
          }}<input
            class="input"
            data-event="field-list"
            v-model="fields"
            spellcheck="false"
            placeholder="data.previous, data.text"
        /></label>
        <small>{{
          tr(
            '逗号分隔，留空使用默认字段。回复依赖消息编号时请保留 id。',
            'Comma-separated. Blank uses defaults. Keep id if required for replies.',
          )
        }}</small>
      </template>
      <template v-else-if="options.format === 'template'">
        <label
          >{{ tr('模板', 'Template')
          }}<textarea
            class="textarea"
            v-model="options.template"
            rows="3"
            spellcheck="false"
            :placeholder="'QQ ' + '{{data.text}}'"
          />
        </label>
        <small>{{
          tr(
            '只读取模板引用的字段。缺失字段留空，数组逐行显示，消息内容自动转义。',
            'Only referenced fields are used. Missing fields are skipped, arrays expand by line, and content is escaped.',
          )
        }}</small>
      </template>
      <small v-else>{{ tr('包含事件 ID、时间、来源及全部数据。', 'Includes ID, time, source and all data.') }}</small>
    </div>
  </SettingsGroup>
  <template v-if="sub.presentation">
    <SettingsGroup :title="tr('指令与上下文', 'Instructions and context')">
      <div class="form">
        <label
          >{{ tr('订阅指令（选填）', 'Instruction (optional)')
          }}<textarea v-model="instruction" class="textarea" rows="2" />
        </label>
        <SelectField
          v-if="instruction.trim()"
          v-model="options.scope"
          :aria-label="tr('指令作用域', 'Instruction scope')"
          :options="[
            { value: 'run', label: tr('仅本次运行 · 同一订阅只附一次', 'Once per run') },
            { value: 'each', label: tr('每条事件都附带', 'Every event') },
          ]"
        />
        <span>{{ tr('事件正文保留', 'Keep event text') }}</span>
        <SelectField
          v-model="keep"
          :aria-label="tr('事件正文保留', 'Keep event text')"
          :options="[
            { value: 'always', label: tr('保留在上下文中', 'Keep in context') },
            { value: 'run', label: tr('仅本次运行', 'This run only') },
            { value: 'latest', label: tr('仅最新一条', 'Latest only') },
            { value: 'recent', label: tr('最近几条', 'Most recent') },
          ]"
        />
        <label v-if="keep === 'recent'"
          >{{ tr('保留条数', 'Number to keep')
          }}<input type="number" class="input" v-model.number="recent" min="1" max="1000"
        /></label>
      </div>
    </SettingsGroup>
    <SettingsGroup v-if="sub.mode === 'wake'" :title="tr('投递策略', 'Delivery')">
      <SwitchRow
        v-model="options.queue_busy"
        :name="tr('繁忙时等待', 'Wait while busy')"
        :hint="
          tr(
            '会话或服务繁忙时最多重试 60 次。暂停或达到额度时仍进入收件箱。',
            'Retry up to 60 times when busy. Paused or over budget goes to the inbox.',
          )
        "
      />
      <div class="form">
        <label
          >{{ tr('合并窗口（毫秒，0 为不合并）', 'Merge window (ms, 0 disables)')
          }}<input class="input" type="number" min="0" max="30000" v-model.number="options.merge_ms"
        /></label>
        <template v-if="options.merge_ms > 0">
          <label
            >{{ tr('分组字段', 'Group by') }}<input class="input" v-model="options.group_by" placeholder="data.chat"
          /></label>
          <small>{{
            tr(
              '外部事件须按可信的聊天标识分组。合并多条时无法绑定单条回复。',
              'External events require a trusted chat key. A merged run has no single reply binding.',
            )
          }}</small>
        </template>
      </div>
    </SettingsGroup>
    <SettingsGroup
      :title="tr('模型输入预览', 'Preview model input')"
      :note="tr('使用示例数据，不触发唤醒或调用模型。', 'Sample data only. No wake or model call.')"
    >
      <div class="form">
        <label>data (JSON)<textarea class="textarea" rows="2" spellcheck="false" v-model="sample" /></label>
        <button class="btn" data-event="preview" type="button" :disabled="loading" @click="inspect">
          {{ tr('预览', 'Preview') }}
        </button>
        <small v-if="error" role="alert">{{ error }}</small>
        <template v-if="preview">
          <small v-if="preview.temporary">{{ tr('本次运行指令', 'Run instruction') }}</small>
          <pre v-if="preview.temporary">{{ preview.temporary.trimEnd() }}</pre>
          <small>{{ tr('事件正文', 'Event text') }}</small>
          <pre data-event="preview-text">{{ preview.text }}</pre>
          <small>{{
            tr(
              `合计约 ${preview.estimated_tokens} Token（按 UTF-8 字节数 ÷ 4 粗估）`,
              `About ${preview.estimated_tokens} tokens (UTF-8 bytes / 4)`,
            )
          }}</small>
          <details>
            <summary>{{ tr('完整示例事件', 'Full sample event') }}</summary>
            <pre>{{ JSON.stringify(preview.event, null, 2) }}</pre>
          </details>
        </template>
      </div>
    </SettingsGroup>
  </template>
</template>
<style scoped>
.form,
label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  min-width: 0;
}
.form {
  padding: var(--settings-gutter);
}
.form :is(input, textarea) {
  min-width: 0;
  width: 100%;
}
small,
summary {
  font-size: 12px;
  line-height: 1.5;
  color: var(--fg-subtle);
}
summary {
  cursor: pointer;
}
pre {
  font: 13px/1.55 var(--mono);
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
</style>
