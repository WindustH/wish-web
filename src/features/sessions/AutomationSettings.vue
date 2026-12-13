<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { automation } from '../../core/api/endpoints.ts';
import { intlLocale, tr } from '../../core/i18n/tr.ts';
import { deliveryLabel, deliveryReason, eventLabel } from './eventPresentation.ts';
import Icon from '../../ui/components/Icon.vue';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import SettingsGroup from '../../domain/settings/SettingsGroup.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import SelectField from '../../ui/components/SelectField.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';

const props = defineProps<{ session: string }>();
defineEmits<{ close: [] }>();
const mobile = useIsMobile();
type Policy = {
  allow_wake: boolean;
  paused: boolean;
  unlimited?: boolean;
  max_turns?: number;
  unlimited_turns?: boolean;
  hourly: number;
  daily: number;
  cooldown: number;
};
type Subscription = {
  id: string;
  kind: string;
  name: string;
  mode: string;
  enabled: boolean;
  agent: boolean;
  has_token?: boolean;
  model_fields?: string[];
  due?: number;
  dropped: number;
};
type Delivery = {
  id: number;
  status: string;
  subscription: string;
  error?: string;
  event: { type: string; time: number; source: string; data: unknown };
};
const data = ref<{ types: string[]; subscriptions: Subscription[]; inbox: Delivery[]; policy: Policy }>();
const policy = ref<Policy>();
const fresh = () => ({
  kind: 'timer.fired',
  mode: 'inbox',
  name: '',
  source: '',
  after: 60,
  interval: 0,
  filter: '',
  instruction: '',
  once: false,
  equals: '',
});
const rule = ref(fresh());
const tab = ref<'overview' | 'new' | 'policy' | 'fields'>('overview');
const editing = ref<Subscription>();
const fields = ref('');
function editFields(s: Subscription) {
  editing.value = s;
  fields.value = s.model_fields?.join(', ') ?? '';
  tab.value = 'fields';
}
function save() {
  if (tab.value === 'policy') return savePolicy();
  if (tab.value === 'new') return subscribe();
  if (tab.value !== 'fields' || !editing.value) return;
  const keys = [...new Set(fields.value.split(/[,，\s]+/u).filter(Boolean))];
  if (keys.length > 16 || keys.some((key) => !/^(?:id|time|type|source|data(?:\.[\p{L}\p{N}_-]+)?)$/u.test(key))) {
    error.value = tr('最多 16 个字段，请检查字段名。', 'Check the field names. Up to 16 fields.');
    return;
  }
  void request({ action: 'project', id: editing.value.id, model_fields: keys });
}
const busy = ref(false),
  error = ref(''),
  secret = ref(''),
  deleting = ref(''),
  rotating = ref('');
const timer = computed(() => rule.value.kind === 'timer.fired');
const scoped = computed(() => !['timer.fired', 'external.received', 'session.created'].includes(rule.value.kind));
const modes = computed(() => [
  { value: 'inbox', label: tr('仅收件箱', 'Inbox only') },
  { value: 'notify', label: tr('收件箱并提醒在线客户端', 'Inbox and notify online clients') },
  { value: 'context', label: tr('下次运行时带入上下文', 'Include on next run') },
  { value: 'wake', label: tr('自动唤醒', 'Wake automatically') },
]);
const modeName = (mode: string) =>
  ({
    wake: tr('自动唤醒', 'Wake'),
    context: tr('上下文', 'Context'),
    notify: tr('提醒', 'Notify'),
    inbox: tr('收件箱', 'Inbox'),
  })[mode] ?? mode;
const formatter = computed(
  () =>
    new Intl.DateTimeFormat(intlLocale(), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }),
);
const date = (time: number) => formatter.value.format(time * 1000);
function subscriptionInfo(s: Subscription) {
  return [
    s.name && eventLabel(s.kind),
    s.agent && tr('Agent 创建', 'By agent'),
    s.due ? date(s.due) : '',
    s.dropped ? tr(`丢弃 ${s.dropped} 条`, `${s.dropped} dropped`) : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
function resetConfirmation(id: string) {
  if (rotating.value === id) rotating.value = '';
  if (deleting.value === id) deleting.value = '';
}
function remove(id: string) {
  rotating.value = '';
  if (deleting.value === id) void request({ action: 'unsubscribe', id });
  else deleting.value = id;
}
async function request(action?: Record<string, unknown>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  rotating.value = '';
  deleting.value = '';
  try {
    if (action) {
      const result = await automation(props.session, action);
      secret.value = '';
      if (result.token)
        secret.value = `POST /api/event-sources/${result.id}/events\nAuthorization: Bearer ${result.token}`;
      tab.value = 'overview';
      if (action.action === 'subscribe') rule.value = fresh();
    }
    const next = await automation(props.session, { action: 'list' });
    data.value = next;
    policy.value = { ...next.policy };
  } catch (e) {
    error.value = String(e);
  } finally {
    busy.value = false;
  }
}
function savePolicy() {
  const draft = policy.value;
  const saved = data.value?.policy;
  if (!draft || !saved) return;
  // Hidden numeric fields must not send unfinished edits or overwrite the saved limits.
  const value = { ...draft };
  if (draft.unlimited) {
    value.hourly = saved.hourly;
    value.daily = saved.daily;
    value.cooldown = saved.cooldown;
  }
  if (saved.max_turns !== undefined) {
    if (draft.unlimited_turns) value.max_turns = saved.max_turns;
    else if (
      !Number.isInteger(draft.max_turns) ||
      !draft.max_turns ||
      draft.max_turns < 1 ||
      draft.max_turns > 4294967295
    ) {
      error.value = tr(
        '每次唤醒的轮数须为 1 到 4294967295 之间的整数。',
        'Enter a whole number of turns from 1 to 4294967295.',
      );
      return;
    }
  }
  void request({ action: 'policy', policy: value });
}
function issueToken(s: Subscription) {
  if (s.has_token && rotating.value !== s.id) {
    rotating.value = s.id;
    deleting.value = '';
    return;
  }
  void request({ action: 'rotate_token', id: s.id });
}
function subscribe() {
  const { name, kind, mode, source, after, interval, instruction, filter, once, equals } = rule.value;
  try {
    const details = timer.value
      ? { after, interval }
      : { source: scoped.value ? source.trim() : '', once, filter, equals: JSON.parse(equals.trim() || '{}') };
    void request({
      action: 'subscribe',
      rule: { name, kind, mode, ...details, instruction: ['wake', 'context'].includes(mode) ? instruction : '' },
    });
  } catch {
    error.value = tr('匹配条件需要 JSON 对象', 'Use a JSON object for matching');
  }
}
onMounted(() => request());
</script>
<template>
  <SettingsPage
    :page="mobile"
    :title="tr('事件与唤醒', 'Events and wake-ups')"
    content-class="tool-settings-dialog"
    :dismissable="!busy"
    @close="$emit('close')"
  >
    <fieldset class="settings-form automation" :disabled="busy">
      <div v-if="secret" class="credential">
        <strong>{{ tr('仅显示一次，请安全保存', 'Shown once. Keep this secret safe.') }}</strong>
        <pre>{{ secret }}</pre>
        <button type="button" class="btn" @click="secret = ''">{{ tr('隐藏', 'Hide') }}</button>
      </div>
      <template v-if="data && policy">
        <template v-if="tab === 'overview'">
          <button type="button" class="set-card policy-link" data-event="policy" @click="tab = 'policy'">
            <Icon :name="policy.paused ? 'pause' : 'bell'" :size="19" class="policy-icon" />
            <span class="copy">
              <strong>{{
                policy.paused
                  ? tr('自动投递已暂停', 'Delivery paused')
                  : policy.allow_wake
                    ? tr('自动唤醒已开启', 'Wake-ups on')
                    : tr('自动唤醒已关闭', 'Wake-ups off')
              }}</strong>
              <small v-if="policy.allow_wake"
                >{{
                  policy.unlimited
                    ? tr('唤醒频率不限', 'Unlimited frequency')
                    : tr(
                        `每小时 ${policy.hourly} 次 · 每天 ${policy.daily} 次 · 间隔 ${policy.cooldown} 秒`,
                        `${policy.hourly}/hour · ${policy.daily}/day · ${policy.cooldown}s cooldown`,
                      )
                }}
                ·
                {{
                  policy.unlimited_turns
                    ? tr('每次不限轮数', 'Unlimited turns')
                    : tr(`每次最多 ${policy.max_turns ?? 8} 轮`, `Up to ${policy.max_turns ?? 8} turns each`)
                }}</small
              >
            </span>
            <span class="action">{{ tr('唤醒策略', 'Wake policy') }}<Icon name="chevron-right" :size="16" /></span>
          </button>
          <section class="set-section">
            <header class="set-section-head line">
              <h3>
                {{ tr('订阅', 'Subscriptions') }}<small class="settings-scope">{{ data.subscriptions.length }}</small>
              </h3>
              <button type="button" class="btn ghost add" data-event="new" @click="tab = 'new'">
                <Icon name="plus" :size="16" />{{ tr('新增订阅', 'Add subscription') }}
              </button>
            </header>
            <div class="set-card">
              <small class="empty" v-if="!data.subscriptions.length">{{
                tr('本会话还没有订阅', 'No subscriptions in this session')
              }}</small>
              <details
                v-for="s in data.subscriptions"
                :key="s.id"
                class="subscription"
                @toggle="resetConfirmation(s.id)"
              >
                <summary>
                  <span class="copy">
                    <strong>{{ s.name || eventLabel(s.kind) }}</strong>
                    <small v-if="s.name || s.agent || s.due || s.dropped">{{ subscriptionInfo(s) }}</small>
                  </span>
                  <span class="mode">{{ s.enabled ? modeName(s.mode) : tr('已结束', 'Finished') }}</span>
                  <Icon name="chevron-right" class="caret" :size="16" />
                </summary>
                <div class="actions">
                  <button v-if="s.model_fields" type="button" data-event="fields" class="btn sm" @click="editFields(s)">
                    <Icon name="filter" :size="15" />{{ tr('模型字段', 'Model fields') }}
                  </button>
                  <button
                    v-if="s.enabled && s.kind === 'external.received' && s.has_token !== undefined"
                    type="button"
                    class="btn sm"
                    data-event="token"
                    @click="issueToken(s)"
                  >
                    <Icon name="key" :size="15" />{{
                      !s.has_token
                        ? tr('签发令牌', 'Issue token')
                        : rotating === s.id
                          ? tr('确认使旧令牌失效？', 'Invalidate old token?')
                          : tr('重置令牌', 'Reset token')
                    }}
                  </button>
                  <button type="button" class="btn sm" :class="{ danger: deleting === s.id }" @click="remove(s.id)">
                    <Icon name="trash-2" :size="15" />{{
                      deleting === s.id ? tr('确认删除并清空投递', 'Delete with deliveries?') : tr('移除', 'Remove')
                    }}
                  </button>
                </div>
                <pre>{{ JSON.stringify(s, null, 2) }}</pre>
              </details>
            </div>
          </section>
          <SettingsGroup
            :title="tr('收件箱', 'Inbox')"
            :scope="String(data.inbox.length)"
            :note="
              data.inbox.length
                ? tr(
                    '确认后从收件箱移除。最多显示最早的 100 条。',
                    'Acknowledge to remove. Showing up to 100 oldest items.',
                  )
                : undefined
            "
          >
            <small class="empty" v-if="!data.inbox.length">{{ tr('暂无事件', 'No events') }}</small>
            <div class="delivery" v-for="d in data.inbox" :key="d.id">
              <details>
                <summary>
                  <span class="copy">
                    <strong>{{
                      data.subscriptions.find((s) => s.id === d.subscription)?.name || eventLabel(d.event.type)
                    }}</strong>
                    <small v-if="d.error" class="reason">{{ deliveryReason(d.error) }}</small>
                    <small
                      >{{ date(d.event.time) }} ·
                      {{
                        d.error && d.status === 'inbox' ? tr('未唤醒', 'Not activated') : deliveryLabel(d.status)
                      }}</small
                    >
                  </span>
                  <Icon name="chevron-right" class="caret" :size="16" />
                </summary>
                <pre>{{ JSON.stringify(d.event, null, 2) }}</pre>
              </details>
              <button
                v-if="['inbox', 'notified', 'error'].includes(d.status)"
                type="button"
                data-event="ack"
                class="btn ghost ack"
                @click="request({ action: 'ack', id: d.id })"
              >
                <Icon name="check" :size="16" />{{ tr('确认', 'Acknowledge') }}
              </button>
            </div>
          </SettingsGroup>
        </template>
        <template v-else-if="tab === 'policy'">
          <SettingsGroup
            :title="tr('唤醒策略', 'Wake policy')"
            :note="
              tr(
                '仅作用于本会话。自动运行会产生费用，使用会话已有权限（包括已开启的 Shell）。只连接可信来源。',
                'This session only. Automatic runs incur costs and use existing permissions, including Shell if enabled. Only connect trusted sources.',
              )
            "
          >
            <SwitchRow v-model="policy.allow_wake" :name="tr('允许自动唤醒', 'Allow automatic wake-ups')" />
            <SwitchRow
              v-model="policy.paused"
              :name="tr('暂停唤醒与上下文投递', 'Pause wake-ups and context')"
              :hint="tr('手动停止运行也会暂停自动投递。', 'Stopping a run also pauses delivery.')"
            />
          </SettingsGroup>
          <SettingsGroup
            :title="tr('唤醒频率', 'Wake frequency')"
            :note="
              tr(
                '会话忙碌、暂停或触发限制时，事件只进入收件箱。',
                'If busy, paused or limited, events go to the inbox instead.',
              )
            "
          >
            <SwitchRow
              v-if="policy.unlimited !== undefined"
              v-model="policy.unlimited"
              data-event="unlimited"
              :name="tr('不限唤醒频率', 'Unlimited frequency')"
              :hint="tr('取消每小时、每天的次数上限和冷却时间。', 'No hourly or daily limits and no cooldown.')"
            />
            <template v-if="!policy.unlimited">
              <label class="set-row inline"
                ><span>{{ tr('每小时最多唤醒次数', 'Max wake-ups per hour') }}</span
                ><input type="number" min="1" max="60" v-model.number="policy.hourly"
              /></label>
              <label class="set-row inline"
                ><span>{{ tr('每天最多唤醒次数（UTC）', 'Max wake-ups per UTC day') }}</span
                ><input type="number" min="1" max="500" v-model.number="policy.daily"
              /></label>
              <label class="set-row inline"
                ><span>{{ tr('最短间隔（秒）', 'Min interval (seconds)') }}</span
                ><input type="number" min="5" max="86400" v-model.number="policy.cooldown"
              /></label>
            </template>
          </SettingsGroup>
          <SettingsGroup
            v-if="policy.unlimited_turns !== undefined && policy.max_turns !== undefined"
            :title="tr('单次唤醒轮数', 'Turns per wake-up')"
            :note="
              tr(
                '每次模型调用计一轮，从下次自动唤醒起生效。手动对话不受影响。',
                'Each model call counts as one turn. Applies from the next wake-up, not to manual conversations.',
              )
            "
          >
            <SwitchRow
              v-model="policy.unlimited_turns"
              data-event="unlimited-turns"
              :name="tr('不限轮数', 'Unlimited turns')"
              :hint="
                tr(
                  '自动运行可能持续调用模型并产生费用，可手动停止。',
                  'Automatic runs may keep calling the model and incurring costs. You can stop them manually.',
                )
              "
            />
            <label v-if="!policy.unlimited_turns" class="set-row inline"
              ><span>{{ tr('每次最多运行轮数', 'Maximum turns per wake-up') }}</span
              ><input
                data-event="max-turns"
                type="number"
                min="1"
                step="1"
                max="4294967295"
                v-model.number="policy.max_turns"
            /></label>
          </SettingsGroup>
        </template>
        <SettingsGroup
          v-else-if="tab === 'fields' && editing"
          :title="editing.name || eventLabel(editing.kind)"
          :note="
            tr(
              '仅影响后续投递给模型的内容。收件箱和时间轴详情仍保留完整事件。',
              'Only future model inputs change. The inbox and timeline retain the full event.',
            )
          "
        >
          <div class="box">
            <label
              >{{ tr('模型字段', 'Model fields')
              }}<input
                data-event="field-list"
                v-model="fields"
                spellcheck="false"
                placeholder="data.previous, data.text, id"
            /></label>
            <small>{{
              tr(
                '用逗号分隔，留空恢复默认。可选 data.字段名、data、id、type、source、time，最多 16 个。',
                'Separate with commas. Leave blank to reset. Choose up to 16: data.key, data, id, type, source, time.',
              )
            }}</small>
            <small v-if="editing.kind === 'external.received'">{{
              tr('如果回复消息需要事件 ID，请保留 id。', 'Keep id if the integration needs it for replies.')
            }}</small>
          </div>
        </SettingsGroup>
        <SettingsGroup v-else :title="tr('新增订阅', 'Add subscription')">
          <div class="box">
            <label>{{ tr('名称（选填）', 'Name (optional)') }}<input v-model="rule.name" maxlength="128" /></label>
            <div>{{ tr('事件类型', 'Event type') }}</div>
            <SelectField
              :aria-label="tr('事件类型', 'Event type')"
              v-model="rule.kind"
              :options="data.types.map((value) => ({ label: eventLabel(value), value }))"
            />
            <template v-if="timer"
              ><label
                >{{ tr('首次延迟（秒）', 'First delay (seconds)')
                }}<input type="number" min="1" v-model.number="rule.after" /></label
              ><label
                >{{ tr('重复间隔（0 为单次，重复至少 60 秒）', 'Repeat seconds (0 once, minimum 60)')
                }}<input type="number" min="0" v-model.number="rule.interval" /></label
            ></template>
            <label v-else-if="scoped"
              >{{ tr('来源会话 ID（留空表示本会话）', 'Source session ID (blank for this session)')
              }}<input v-model="rule.source"
            /></label>
            <small v-else-if="rule.kind === 'external.received'">{{
              tr(
                '创建后显示接入令牌。仅接收 CloudEvents 1.0 JSON，请勿传递秘密。',
                'A token is shown after creation. CloudEvents 1.0 JSON only; do not send secrets.',
              )
            }}</small>
            <small v-else>{{
              tr('接收用户新建会话的事件，不含对话正文。', 'User-created sessions only. No message text.')
            }}</small>
            <div>{{ tr('投递方式', 'Delivery') }}</div>
            <SelectField v-model="rule.mode" :aria-label="tr('投递方式', 'Delivery')" :options="modes" />
            <small v-if="rule.mode === 'wake'">{{
              tr(
                '需在策略中允许自动唤醒，可能产生费用。不能由本会话自己的消息或任务唤醒。',
                'Requires wake permission and may incur costs. Own messages or tasks cannot wake this session.',
              )
            }}</small>
            <label v-if="['wake', 'context'].includes(rule.mode)"
              >{{ tr('交给 Agent 的指令', 'Instruction for agent') }}<textarea v-model="rule.instruction" rows="3" />
            </label>
            <template v-if="!timer"
              ><label
                >{{ tr('精确匹配 data 字段（JSON，可选）', 'Exact data fields (optional JSON)')
                }}<input v-model="rule.equals" placeholder='{"tool":"shell"}'
              /></label>
              <label
                >{{ tr('无状态 JS 过滤器（可选，返回布尔值）', 'Stateless JS filter (optional, return boolean)')
                }}<textarea
                  v-model="rule.filter"
                  rows="3"
                  spellcheck="false"
                  placeholder="return event.data.exit_code === 0;"
                /></label
            ></template>
          </div>
          <SwitchRow v-if="!timer" v-model="rule.once" :name="tr('仅匹配一次', 'Match once')" />
        </SettingsGroup>
      </template>
    </fieldset>
    <template #footer>
      <span v-if="error" role="alert">{{ error }}</span>
      <button type="button" class="btn" v-if="tab === 'overview'" :disabled="busy" @click="request()">
        {{ tr('刷新', 'Refresh') }}
      </button>
      <template v-else
        ><button
          type="button"
          class="btn"
          :disabled="busy"
          @click="
            tab = 'overview';
            error = '';
            if (data) policy = { ...data.policy };
          "
        >
          {{ tr('取消', 'Cancel') }}
        </button>
        <button type="button" class="btn primary" data-event="save" :disabled="busy" @click="save">
          {{ tr('保存', 'Save') }}
        </button></template
      >
    </template>
  </SettingsPage>
</template>
<style scoped>
.automation {
  font-size: 14px;
  overflow-wrap: anywhere;
  min-width: 0;
}
.box,
.credential {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  grid-template-columns: minmax(0, 1fr);
}
.credential {
  margin-bottom: 16px;
  border: 1px solid var(--line);
  border-radius: 14px;
}
.line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
label {
  display: grid;
  gap: 6px;
}
input,
textarea {
  font: inherit;
  color: var(--fg);
  background: var(--bg);
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 9px;
}
small {
  color: var(--fg-subtle);
  line-height: 1.5;
}
.policy-link,
summary,
.action,
.actions,
.delivery {
  display: flex;
  align-items: center;
  gap: 10px;
}
.policy-link,
summary {
  text-align: start;
  padding: 13px var(--settings-gutter);
  cursor: pointer;
}
.policy-link {
  width: 100%;
  margin-bottom: 16px;
}
.copy {
  display: grid;
  gap: 3px;
  flex: 1;
  min-width: 0;
}
.copy strong {
  font: 500 var(--settings-row-font)/1.45 var(--font);
}
.copy small,
.empty {
  font-size: 12px;
}
.action,
.btn.add,
.btn.ack {
  font-size: 13px;
  color: var(--fg-muted);
  gap: 4px;
}
.btn.add,
.btn.ack {
  padding: 0 8px;
}
.set-section-head.line {
  margin-bottom: 4px;
}
.policy-icon,
.mode {
  color: var(--fg-muted);
}
.mode {
  font-size: 13px;
  max-width: 42%;
}
.empty {
  display: block;
  text-align: center;
  padding: 20px;
}
.subscription + .subscription,
.delivery + .delivery {
  border-top: 1px solid var(--line);
}
summary {
  list-style: none;
}
summary::-webkit-details-marker {
  display: none;
}
.caret {
  color: var(--fg-subtle);
  transition: transform var(--dur-fast);
}
details[open] .caret {
  transform: rotate(90deg);
}
@media (hover: hover) {
  summary:hover,
  .policy-link:hover {
    background: var(--bg-hover);
  }
}
.actions {
  padding: 8px var(--settings-gutter);
  flex-wrap: wrap;
}
.actions .btn {
  height: auto;
  min-height: 34px;
  white-space: normal;
}
.delivery {
  padding-right: 6px;
  gap: 0;
}
.delivery details {
  flex: 1;
  min-width: 0;
}
.reason {
  color: var(--fg-muted);
}
details pre {
  margin: 4px var(--settings-gutter) 14px;
  padding: 10px;
  border-radius: var(--radius);
  background: var(--bg-sunken);
  max-height: 36vh;
  overflow: auto;
}
label.set-row {
  grid-template-columns: minmax(0, 1fr) auto;
}
label.set-row input {
  width: 10ch;
  text-align: right;
}

pre {
  font-size: 12px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  user-select: text;
}
[role='alert'] {
  font-size: 12px;
  overflow-wrap: anywhere;
  margin-inline-end: auto;
}
</style>
