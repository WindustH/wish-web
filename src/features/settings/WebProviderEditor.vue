<script setup lang="ts">
import { computed } from 'vue';
import type { WebProviderConfig } from '../../core/configTypes.ts';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
import ProviderAccounts from './ProviderAccounts.vue';
import ExtensionServiceEditor from './ExtensionServiceEditor.vue';

const props = defineProps<{
  family: 'search' | 'fetch';
  value: WebProviderConfig;
  title: string;
  description?: string;
  open: boolean;
  creating?: boolean;
  account?: boolean;
  allowed?: string[];
  explicitAccount?: boolean;
  fixedEndpoint?: boolean;
  addressPlaceholder?: string;
  addressHint?: string;
  docs?: string;
  checking?: boolean;
  busy?: boolean;
  problem?: string;
}>();
const emit = defineEmits<{ close: []; remove: []; check: [] }>();
const address = computed({
  get: () => props.value.base_url ?? '',
  set: (value: string) => {
    props.value.base_url = value.trim() || null;
  },
});
</script>

<template>
  <ExtensionServiceEditor
    :open="open"
    :creating="creating"
    :title="title"
    @close="emit('close')"
    @remove="emit('remove')"
  >
    <div class="extension-service-fields" :class="`${family}-form`">
      <p v-if="description" class="web-provider-note">{{ description }}</p>
      <div class="set-card">
        <SwitchRow v-model="value.enabled" :name="tr('启用', 'Enabled')" />
        <div v-if="account" class="set-row stacked">
          <span class="set-label">{{ tr('账户', 'Account') }}</span>
          <ProviderAccounts
            :family="family"
            :value="value"
            :allowed="allowed"
            :preset="allowed?.[0]"
            :explicit-account="explicitAccount"
          />
        </div>
        <label v-if="!fixedEndpoint" class="set-row stacked">
          <span class="set-label"
            ><span>{{ tr('接口基础地址', 'Base URL') }}</span
            ><small v-if="addressHint">{{ addressHint }}</small></span
          >
          <input
            v-model="address"
            class="input"
            :placeholder="addressPlaceholder"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
        </label>
        <SwitchRow v-model="value.proxy_enabled" :name="tr('使用代理', 'Use proxy')" />
      </div>
      <p v-if="problem && value.enabled" class="web-provider-note">{{ problem }}</p>
      <a v-if="docs" :href="docs" target="_blank" rel="noreferrer">{{ tr('服务文档', 'Service documentation') }}</a>
    </div>
    <template #actions>
      <button type="button" class="btn" :disabled="busy || checking" @click="emit('check')">
        <Icon :name="checking ? 'loader-circle' : 'refresh-cw'" :class="{ spin: checking }" />{{ tr('测试', 'Test') }}
      </button>
    </template>
  </ExtensionServiceEditor>
</template>

<style scoped>
.web-provider-note {
  margin: 0;
  color: var(--fg-muted);
  font-size: 13px;
  line-height: 1.6;
}
</style>
