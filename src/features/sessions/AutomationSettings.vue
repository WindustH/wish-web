<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { automation } from '../../core/api/endpoints.ts';
import { tr } from '../../core/i18n/tr.ts';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import SettingsGroup from '../../domain/settings/SettingsGroup.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import SelectField from '../../ui/components/SelectField.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';

const props = defineProps<{ session: string }>();
defineEmits<{ close: [] }>();
const mobile = useIsMobile();
type Policy = { allow_wake: boolean; paused: boolean; hourly: number; daily: number; cooldown: number };
type Subscription = {
  id: string;
  kind: string;
  name: string;
  mode: string;
  enabled: boolean;
  agent: boolean;
  has_token?: boolean;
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
const tab = ref<'overview' | 'new' | 'policy'>('overview');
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
const modeName = (value: string) => modes.value.find((m) => m.value === value)?.label;
const date = (time: number) => new Date(time * 1000).toLocaleString();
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
          <div class="line">
            <strong>{{
              data.policy.paused
                ? tr('自动投递已暂停', 'Automatic delivery paused')
                : data.policy.allow_wake
                  ? tr('已允许唤醒', 'Wake-ups allowed')
                  : tr('不允许自动唤醒', 'Wake-ups off')
            }}</strong>
            <button type="button" data-event="policy" class="btn" @click="tab = 'policy'">
              {{ tr('唤醒策略', 'Wake policy') }}
            </button>
          </div>
          <SettingsGroup
            :title="tr('订阅', 'Subscriptions')"
            :note="tr('仅作用于本会话，更改立即生效。', 'Applies to this session immediately.')"
          >
            <div class="box" v-for="s in data.subscriptions" :key="s.id">
              <details>
                <summary>{{ s.name || s.kind }} · {{ modeName(s.mode) }} {{ s.agent ? ' · Agent' : '' }}</summary>
                <pre>{{ JSON.stringify(s, null, 2) }}</pre>
              </details>
              <div class="line">
                <small
                  >{{ s.enabled ? (s.due ? date(s.due) : s.kind) : tr('已结束', 'Finished') }}
                  {{ s.dropped ? tr(`丢弃 ${s.dropped}`, `${s.dropped} dropped`) : '' }}</small
                >
                <button
                  v-if="s.enabled && s.kind === 'external.received' && s.has_token !== undefined"
                  type="button"
                  class="btn"
                  data-event="token"
                  @click="issueToken(s)"
                >
                  {{
                    !s.has_token
                      ? tr('签发令牌', 'Issue token')
                      : rotating === s.id
                        ? tr('确认使旧令牌失效？', 'Invalidate old token?')
                        : tr('重置令牌', 'Reset token')
                  }}
                </button>
                <button
                  type="button"
                  class="btn"
                  @click="deleting === s.id ? request({ action: 'unsubscribe', id: s.id }) : (deleting = s.id)"
                >
                  {{ deleting === s.id ? tr('确认删除并清空投递', 'Delete with deliveries?') : tr('移除', 'Remove') }}
                </button>
              </div>
            </div>
            <div class="box">
              <button type="button" class="btn" data-event="new" @click="tab = 'new'">
                ＋ {{ tr('新增订阅', 'Add subscription') }}
              </button>
            </div>
          </SettingsGroup>
          <SettingsGroup
            :title="tr('收件箱', 'Inbox')"
            :note="tr('最多显示最早的 100 条。确认后移除。', 'Up to 100 oldest items. Acknowledge to remove.')"
          >
            <div v-if="!data.inbox.length" class="box">{{ tr('暂无事件', 'No events') }}</div>
            <div class="box" v-for="d in data.inbox" :key="d.id">
              <details>
                <summary>
                  {{ data.subscriptions.find((s) => s.id === d.subscription)?.name || d.event.type }} · {{ d.status }}
                </summary>
                <pre>{{ JSON.stringify(d.event, null, 2) }}</pre>
              </details>
              <small v-if="d.error">{{ d.error }}</small>
              <div class="line">
                <small>{{ date(d.event.time) }}</small>
                <button
                  type="button"
                  data-event="ack"
                  v-if="['inbox', 'notified', 'error'].includes(d.status)"
                  class="btn"
                  @click="request({ action: 'ack', id: d.id })"
                >
                  {{ tr('确认', 'Acknowledge') }}
                </button>
              </div>
            </div>
          </SettingsGroup>
        </template>
        <SettingsGroup
          v-else-if="tab === 'policy'"
          :title="tr('唤醒策略', 'Wake policy')"
          :note="
            tr(
              '自动运行会产生模型费用，并使用会话现有的工具权限（包括已开启的 Shell）。一次最多 8 轮。只连接可信来源。',
              'Automatic runs incur model costs and use existing permissions, including Shell if enabled. Up to 8 turns per activation. Only connect trusted sources.',
            )
          "
        >
          <SwitchRow v-model="policy.paused" :name="tr('暂停唤醒与上下文投递', 'Pause wake-ups and context')" />
          <SwitchRow v-model="policy.allow_wake" :name="tr('允许自动唤醒', 'Allow automatic wake-ups')" />
          <div class="box">
            <label
              >{{ tr('每小时最多唤醒次数', 'Max wake-ups per hour')
              }}<input type="number" min="1" max="60" v-model.number="policy.hourly"
            /></label>
            <label
              >{{ tr('每天最多唤醒次数（UTC）', 'Max wake-ups per UTC day')
              }}<input type="number" min="1" max="500" v-model.number="policy.daily"
            /></label>
            <label
              >{{ tr('最短间隔（秒）', 'Min interval (seconds)')
              }}<input type="number" min="5" max="86400" v-model.number="policy.cooldown"
            /></label>
            <small>{{
              tr(
                '暂停、繁忙或达到上限时，唤醒事件只进入收件箱。停止运行也会暂停自动投递。',
                'Paused, busy or over budget: wake-ups go to the inbox. Interrupting a run also pauses automatic delivery.',
              )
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
              :options="data.types.map((value) => ({ label: value, value }))"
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
        <button
          type="button"
          class="btn primary"
          data-event="save"
          :disabled="busy"
          @click="tab === 'policy' ? request({ action: 'policy', policy }) : subscribe()"
        >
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
.box + .box {
  border-top: 1px solid var(--line);
}
.credential {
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
summary {
  cursor: pointer;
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
