<script setup lang="ts">
import { inject, onMounted } from 'vue';
import { deviceProxyDraftKey } from './useDeviceProxyDraft.ts';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import SwitchRow from '../../domain/settings/SwitchRow.vue';
const { saved, url, backend, busy, error, applied, dirty, damaged, save, load } = inject(deviceProxyDraftKey)!;
onMounted(load);
</script>
<template>
  <section class="set-section" data-setting="device">
    <header class="set-section-head">
      <h3>{{ tr('本机代理', 'Device proxy') }}</h3>
      <p>
        {{
          tr(
            '用于本机浏览器。留空沿用设备默认设置，修改后重启 Wish 生效。',
            'Used by the device browser. Leave blank for the device default. Restart Wish to apply changes.',
          )
        }}
      </p>
    </header>
    <div class="set-card">
      <label class="set-row">
        <span class="set-label"
          ><span>{{ tr('代理地址', 'Proxy URL') }}</span
          ><small>HTTP / SOCKS5</small></span
        >
        <input
          v-model.trim="url"
          class="input"
          type="url"
          placeholder="socks5://127.0.0.1:1080"
          autocomplete="off"
          autocapitalize="none"
          :spellcheck="false"
          :disabled="!saved || busy"
        />
      </label>
      <SwitchRow
        v-model="backend"
        :disabled="!saved || busy || !url"
        :name="tr('连接 Wish 后端时也使用代理', 'Also proxy connections to the Wish server')"
      />
    </div>
    <div v-if="error" class="proxy-feedback is-error" role="alert">
      <span>{{ error }}</span>
      <button v-if="damaged && !dirty" class="btn sm" :disabled="busy" @click="save">
        {{ tr('重置本机代理', 'Reset device proxy') }}
      </button>
    </div>
    <p v-else-if="applied && !dirty" class="proxy-feedback is-saved" role="status">
      <Icon name="check" :size="14" />
      <span>{{ tr('已保存，重启 Wish 后生效。', 'Saved. Restart Wish to apply.') }}</span>
    </p>
  </section>
</template>
<style scoped>
.proxy-feedback {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 2px 0;
  font-size: 12.5px;
  line-height: 1.5;
}
.proxy-feedback.is-saved {
  color: var(--fg-muted);
}
.proxy-feedback.is-saved :deep(.icon) {
  flex: none;
  color: var(--accent);
}
.proxy-feedback.is-error {
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin: 10px 0 0;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  background: color-mix(in srgb, var(--danger) 10%, transparent);
  color: var(--danger);
}
</style>
