<script setup lang="ts">
import { isNativeApp } from '../../platform/native.ts';
import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import CopyButton from '../../ui/components/CopyButton.vue';
import Icon from '../../ui/components/Icon.vue';
import { useSubscriptionLogin, type SubscriptionKind } from './useSubscriptionLogin.ts';

const props = defineProps<{
  provider: string;
  kind: SubscriptionKind;
  save: () => Promise<boolean>;
  disabled?: boolean;
  signedIn?: boolean;
}>();
const emit = defineEmits<{ complete: [] }>();
const {
  checkBeforeClose,
  completed,
  closeUnconfirmed,
  stopWaiting,
  starting,
  submitting,
  recovering,
  url,
  code,
  callbackUrl,
  message,
  start,
  reopen,
  complete,
} = useSubscriptionLogin(props, () => emit('complete'));
const name = computed(() => ({ google: 'Google', chatgpt: 'ChatGPT', copilot: 'GitHub' })[props.kind]);
defineExpose({ checkBeforeClose });
const saved = computed(() => props.signedIn || completed.value);
const signInLabel = computed(() => {
  if (url.value) return tr('重新打开授权页面', 'Reopen authorization page');
  if (saved.value) return tr(`重新通过 ${name.value} 登录`, `Sign in with ${name.value} again`);
  return tr(`通过 ${name.value} 登录`, `Sign in with ${name.value}`);
});
</script>

<template>
  <div class="subscription-signin">
    <p v-if="saved" class="signin-saved" role="status">
      <Icon name="check" :size="16" />{{ tr('已登录，凭据已保存。', 'Signed in. Credentials saved.') }}
    </p>
    <div class="signin-actions">
      <button
        type="button"
        class="btn primary"
        :disabled="disabled || starting || submitting"
        @click="url ? reopen() : start()"
      >
        <Icon name="external-link" :size="16" />
        {{ signInLabel }}
      </button>
      <CopyButton v-if="url" :text="url" :label="tr('复制授权链接', 'Copy authorization link')" />
      <button v-if="url" type="button" class="btn ghost" :disabled="starting || submitting" @click="start">
        {{ tr('重新开始登录', 'Restart sign-in') }}
      </button>
    </div>
    <slot />
    <p v-if="message" role="status">{{ message }}</p>
    <div v-if="closeUnconfirmed" class="signin-actions">
      <p role="status">
        {{
          tr(
            '暂时无法核对登录状态，连接恢复后会自动重试。',
            'Sign-in status is unavailable. Wish will retry when the connection recovers.',
          )
        }}
      </p>
      <button type="button" class="btn ghost" @click="stopWaiting">{{ tr('停止等待', 'Stop waiting') }}</button>
    </div>
    <template v-if="code">
      <p>
        {{
          tr(
            '在 GitHub 页面输入设备验证码，授权后返回 Wish。',
            'Enter this device code on GitHub, authorize, then return to Wish.',
          )
        }}
      </p>
      <div class="signin-actions">
        <code>{{ code }}</code
        ><CopyButton :text="code" :label="tr('复制验证码', 'Copy device code')" />
      </div>
    </template>
    <button
      v-if="isNativeApp() && kind !== 'copilot' && !url && !recovering && !disabled && !starting"
      type="button"
      class="btn ghost"
      @click="recovering = true"
    >
      {{ tr('已有浏览器回调链接？', 'Already have a callback URL?') }}
    </button>
    <template v-if="(url || recovering) && kind !== 'copilot'">
      <p>
        {{
          tr(
            '在浏览器中授权，看到登录成功后返回 Wish。如果 localhost 页面打不开或提示手动完成，请复制地址栏里的完整链接，回来粘贴到下方。',
            'Return to Wish after the browser confirms sign-in. If the localhost page cannot load or asks you to finish manually, copy the full address and paste it below.',
          )
        }}
      </p>
      <div class="signin-actions">
        <input
          v-model="callbackUrl"
          class="input"
          type="url"
          :aria-label="tr('授权回调链接', 'Callback URL')"
          :placeholder="tr('粘贴 localhost 链接', 'Paste the localhost URL')"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          @keydown.enter.prevent="complete"
        />
        <button type="button" class="btn" :disabled="submitting || !callbackUrl.trim()" @click="complete">
          {{ submitting ? tr('验证中…', 'Checking…') : tr('完成登录', 'Complete sign-in') }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.subscription-signin {
  display: grid;
  gap: 10px;
  min-width: 0;
  width: 100%;
}
.signin-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.signin-actions .input {
  flex: 1 1 12rem;
  min-width: 0;
}
.subscription-signin p {
  margin: 0;
  color: var(--fg-muted);
  font-size: 13px;
}
.subscription-signin .signin-saved {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--fg);
  font-weight: 600;
}
.subscription-signin code {
  font: 600 20px/1.4 var(--mono);
  letter-spacing: 0.12em;
  user-select: all;
}
</style>
