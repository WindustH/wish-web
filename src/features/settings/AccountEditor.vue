<script setup lang="ts">
import { computed, inject, ref, shallowRef, useId, useTemplateRef, watch } from 'vue';
import SettingHint from '../../domain/settings/SettingHint.vue';
import AccountServicesDialog from '../../domain/settings/AccountServicesDialog.vue';
import type { AccountConfig } from '../../core/configTypes.ts';
import { hasAccountCredentials } from '../../domain/settings/accountCompatibility.ts';
import { accountRemovalPlan } from './accountRemoval.ts';
import { accountServices } from '../../domain/settings/accountServices.ts';
import Icon from '../../ui/components/Icon.vue';
import SettingsPage from '../../ui/components/SettingsPage.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import SelectField from '../../domain/providers/SelectField.vue';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { configDraftKey } from './useConfigDraft.ts';
import SubscriptionSignIn from '../providers/SubscriptionSignIn.vue';
import { REDACTED, secretText, readSecret, writeCredential } from '../../core/secretRef.ts';
import { useAccountCatalog } from './useAccountCatalog.ts';
import { tr } from '../../core/i18n/tr.ts';
const props = defineProps<{ id: string; allowRemove?: boolean; suggestServices?: boolean }>();
const emit = defineEmits<{ close: []; remove: [] }>();
const { draft, saveConfig, load, catalog, extensionPools, searchCatalog, fetchCatalog, imageCatalog, mediaCatalog } =
  inject(configDraftKey)!;
const suggesting = ref(false);
const services = computed(() =>
  accountServices(draft.value, props.id, {
    models: catalog.value,
    extensionPools: extensionPools?.value,
    search: searchCatalog.value,
    fetch: fetchCatalog.value,
    image: imageCatalog.value,
    media: mediaCatalog.value,
  }),
);
const account = computed(() => draft.value.accounts[props.id]);
const requiredFields = computed(
  () => catalog.value.presets.find((preset) => preset.id === account.value?.preset)?.required_credentials,
);
const hadCredentialsAtOpen = !!account.value && hasAccountCredentials(account.value, requiredFields.value);
const signIn = useTemplateRef<InstanceType<typeof SubscriptionSignIn>>('signIn');
const hasUnlinkedChoices = computed(() => {
  if (!services.value.length) return false;
  const { pools, extPools, models, searches, readers, images, media, mcp } = accountRemovalPlan(draft.value, props.id);
  return ![pools, extPools, models, searches, readers, images, media, mcp].some((ids) => ids.length);
});
const shouldSuggestAfterLogin = computed(
  () => hasUnlinkedChoices.value || (!!props.suggestServices && services.value.length > 0),
);
let credentialRefresh: Promise<boolean> | undefined;
let needsCredentialRefresh = false;
function refreshCredentials(): Promise<boolean> {
  needsCredentialRefresh = true;
  credentialRefresh ??= load({ retry: refreshCredentials, retryTransient: true })
    .then((loaded) => {
      if (loaded) {
        needsCredentialRefresh = false;
        if (shouldSuggestAfterLogin.value) suggesting.value = true;
      }
      return loaded;
    })
    .finally(() => {
      credentialRefresh = undefined;
    });
  return credentialRefresh;
}
async function mayClose() {
  if (signIn.value && !(await signIn.value.checkBeforeClose())) return false;
  if (needsCredentialRefresh && !(await refreshCredentials())) return false;
  if (suggesting.value) return false;
  if ((props.suggestServices && services.value.length) || (!hadCredentialsAtOpen && hasUnlinkedChoices.value)) {
    suggesting.value = true;
    return false;
  }
  return true;
}
async function done() {
  if (await mayClose()) emit('close');
}
function addServices(keys: string[]) {
  for (const choice of services.value) if (keys.includes(choice.key)) choice.add();
  emit('close');
}
const mobile = useIsMobile();
const accountCatalog = useAccountCatalog();
// Keep saved placeholders while a replacement is typed and then erased.
const savedSecrets = shallowRef<Partial<AccountConfig>>({});
watch(
  account,
  (value) => {
    savedSecrets.value = JSON.parse(JSON.stringify(value ?? {}));
  },
  { immediate: true },
);
const signedIn = computed(
  () =>
    savedSecrets.value.preset === account.value?.preset &&
    hasAccountCredentials(savedSecrets.value, requiredFields.value),
);
const savedPlaceholder = computed(() => tr('已保存，留空保持不变', 'Saved; leave empty to keep'));
const fields = computed(() => [
  ...new Set([
    ...(accountCatalog.value.find((p) => p.id === account.value.preset)?.fields ?? []),
    ...Object.keys(account.value.credentials ?? {}),
    ...Object.keys(account.value.credentials_env ?? {}),
  ]),
]);
function credentialLabel(name: string) {
  if (name === 'access_key_id') return 'Access Key ID (AK)';
  if (name === 'secret_access_key') return 'Secret Access Key (SK)';
  if (name === 'session_token') return tr('临时安全令牌（可选）', 'Session token (optional)');
  return name;
}
const apiKeyInputId = useId();
const apiKeyHelp = computed(() =>
  savedSecrets.value.api_key === REDACTED
    ? tr(
        '输入密钥或 ${ENV_NAME}。留空会保留已保存的密钥。',
        'Enter a key or ${ENV_NAME}. Leave the field empty to keep the saved key.',
      )
    : tr(
        '输入密钥，或用 ${ENV_NAME} 引用服务器上的环境变量。',
        'Enter a key or use ${ENV_NAME} to reference a server environment variable.',
      ),
);
function key(text: string) {
  const x = readSecret(text, savedSecrets.value.api_key === REDACTED ? REDACTED : null);
  account.value.api_key = x.value;
  account.value.api_key_env = x.env;
}
function field(name: string, text: string) {
  writeCredential(
    (account.value.credentials ??= {}),
    (account.value.credentials_env ??= {}),
    name,
    text,
    savedSecrets.value.credentials?.[name] === REDACTED ? REDACTED : null,
  );
}
</script>
<template>
  <SettingsPage
    v-if="account"
    :open="!suggesting"
    :page="mobile"
    :content-class="mobile ? 'settings-editor mobile-settings-page account-editor' : 'settings-editor account-editor'"
    :title="tr('账户', 'Account')"
    :before-close="mayClose"
    @close="emit('close')"
  >
    <div class="account-form">
      <div class="set-card">
        <label class="set-row stacked"
          ><span class="set-label">{{ tr('名称', 'Name') }}</span
          ><input class="input" v-model="account.name"
        /></label>
        <label class="set-row stacked"
          ><span class="set-label">{{ tr('平台 / 账户类型', 'Platform / account type') }}</span
          ><SelectField
            :model-value="account.preset || 'custom'"
            @update:model-value="account.preset = $event"
            :options="[
              { value: 'custom', label: tr('自定义 API Key', 'Custom API key') },
              ...(account.preset && account.preset !== 'custom' && !accountCatalog.some((p) => p.id === account.preset)
                ? [{ value: account.preset, label: account.preset }]
                : []),
              ...accountCatalog.map((p) => ({
                value: p.id,
                label: p.name,
                brand: p.brand,
                annotation: p.description,
              })),
            ]"
        /></label>
      </div>
      <div class="set-card">
        <div
          v-if="
            account.preset === 'custom' ||
            !account.preset ||
            account.api_key ||
            account.api_key_env ||
            (!fields.includes('access_key_id') && !fields.includes('secret_access_key'))
          "
          class="set-row stacked"
        >
          <div class="set-field-heading">
            <label :for="apiKeyInputId">{{
              account.preset === 'novelai' ? 'Persistent API Token' : 'API Key / Access token'
            }}</label>
            <SettingHint
              icon-only
              :id="apiKeyInputId + '-help'"
              :text="apiKeyHelp"
              :label="tr('密钥说明', 'About this key')"
            />
          </div>
          <input
            :id="apiKeyInputId"
            :aria-describedby="apiKeyInputId + '-help'"
            class="input"
            :type="account.api_key_env ? 'text' : 'password'"
            :value="secretText(account.api_key, account.api_key_env)"
            :placeholder="savedSecrets.api_key === REDACTED ? savedPlaceholder : undefined"
            autocomplete="new-password"
            @input="key(($event.target as HTMLInputElement).value)"
          />
        </div>
        <label v-if="account.preset === 'custom' || !account.preset" class="set-row stacked">
          <span class="set-label">{{ tr('添加凭据字段', 'Add credential field') }}</span>
          <SelectField
            model-value=""
            :options="[
              { value: '', label: tr('选择字段…', 'Choose a field…') },
              ...['access_key_id', 'secret_access_key', 'session_token', 'region', 'access_token', 'refresh_token']
                .filter((name) => !fields.includes(name))
                .map((name) => ({ value: name, label: credentialLabel(name) })),
            ]"
            @update:model-value="
              (name) => {
                if (name) (account.credentials ??= {})[name] = '';
              }
            "
          />
        </label>
        <label v-for="name in fields" :key="name" class="set-row stacked"
          ><span class="set-label">{{ credentialLabel(name) }}</span
          ><input
            class="input"
            type="password"
            :value="secretText(account.credentials?.[name], account.credentials_env?.[name])"
            :placeholder="savedSecrets.credentials?.[name] === REDACTED ? savedPlaceholder : undefined"
            autocomplete="new-password"
            @input="field(name, ($event.target as HTMLInputElement).value)"
        /></label>
      </div>
      <SubscriptionSignIn
        v-if="['openai_codex', 'google_antigravity', 'github_copilot'].includes(account.preset ?? '')"
        ref="signIn"
        :signed-in="signedIn"
        class="set-card account-signin"
        :provider="`account:${id}`"
        :kind="
          account.preset === 'google_antigravity'
            ? 'google'
            : account.preset === 'github_copilot'
              ? 'copilot'
              : 'chatgpt'
        "
        :save="saveConfig"
        @complete="refreshCredentials"
      />
      <button v-if="hasUnlinkedChoices && !suggesting" type="button" class="btn" @click="suggesting = true">
        {{ tr('添加账户服务', 'Add account services') }}
      </button>
      <div class="set-card">
        <SwitchRow
          v-model="account.proxy_enabled"
          :name="tr('登录与续期使用代理', 'Use proxy for sign-in and renewal')"
        />
      </div>
      <p class="hint">
        {{
          tr(
            '更换凭据会应用到此账户关联的所有服务。',
            'Credential changes apply to all services linked to this account.',
          )
        }}
      </p>
    </div>
    <template #footer
      ><button
        v-if="allowRemove !== undefined"
        class="btn ghost icon-only settings-delete"
        :disabled="!allowRemove"
        :aria-label="tr('删除账户', 'Delete account')"
        @click="emit('remove')"
      >
        <Icon :name="allowRemove ? 'trash-2' : 'trash-off'" /></button
      ><button class="btn primary" @click="done">{{ tr('完成', 'Done') }}</button></template
    >
  </SettingsPage>
  <AccountServicesDialog
    v-if="account"
    :open="suggesting"
    :account-name="account.name || id"
    :options="services"
    @close="emit('close')"
    @confirm="addServices"
  />
</template>
<style scoped>
.account-form {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.account-form .set-label {
  font-size: 13px;
  color: var(--fg-muted);
}
.account-signin {
  display: grid;
  gap: 10px;
  padding: 14px;
  overflow-wrap: anywhere;
}
.account-signin p {
  margin: 0;
}
.hint {
  margin: 0 4px;
  color: var(--fg-subtle);
  font-size: 12px;
  line-height: 1.6;
}
@media (max-width: 899px) {
  .account-form {
    gap: 16px;
  }
  .account-form .set-row {
    gap: 5px;
  }
  .account-form .set-row > .input,
  .account-form .set-row > :deep(.control-select) {
    min-height: 34px;
    padding: 4px 0;
    border: 0;
    border-bottom: 1px solid transparent;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    font-size: 16px;
  }
  .account-form .set-row > .input:focus,
  .account-form .set-row > :deep(.control-select:focus-visible),
  .account-form .set-row > :deep(.control-select[data-state='open']) {
    background: transparent;
    border-bottom-color: var(--accent);
  }
  .account-signin {
    border-radius: 18px;
    background: var(--bg-group);
  }
  .hint {
    margin-inline: 14px;
  }
}
</style>
