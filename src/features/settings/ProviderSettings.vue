<script setup lang="ts">
// Model providers edited in the settings draft.
import { inject, onUnmounted } from 'vue';
import Icon from '../../ui/components/Icon.vue';
import AddProvider from './AddProvider.vue';
import PresetProvider from './PresetProvider.vue';
import { configDraftKey } from './useConfigDraft.ts';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { tr } from '../../core/i18n/tr.ts';

defineProps<{ save: () => Promise<boolean> }>();
const isMobile = useIsMobile();
const {
  draft,
  busy,
  catalog,
  adding,
  newProviderId,
  advanced,
  advancedPending,
  providerTitle,
  protocolOptions,
  findPreset,
  load,
  applyAdvanced,
  addProvider,
  changeProtocol,
  removeProvider,
} = inject(configDraftKey)!;
// A provider is new only until this page is left; coming back must not reopen its editor.
onUnmounted(() => {
  newProviderId.value = '';
});
</script>

<template>
  <div class="provider-settings">
    <section class="set-section" data-setting="providers">
      <header class="set-section-head">
        <h3>{{ tr('模型提供商', 'Model providers') }}</h3>
        <p v-if="!isMobile">
          {{
            tr(
              '选择内置集成，或为兼容接口及本地服务添加自定义提供商。',
              'Choose a built-in integration, or add a custom provider for a compatible endpoint or local server.',
            )
          }}
        </p>
      </header>
      <div class="settings-resource-list provider-list">
        <p v-if="!Object.keys(draft.providers).length" class="provider-list-empty">
          {{ tr('还没有添加模型服务。', 'No model providers yet.') }}
        </p>
        <PresetProvider
          v-for="(provider, id) in draft.providers"
          :key="id"
          :id="String(id)"
          :list-title="providerTitle(String(id))"
          :initially-open="id === newProviderId"
          :value="provider"
          :preset="findPreset(provider.preset)"
          :protocols="protocolOptions"
          :save="save"
          :saving="busy"
          @remove="removeProvider(String(id))"
          @protocol="changeProtocol(String(id), $event)"
          @login-complete="load"
        >
          <details
            class="provider-json"
            @toggle="
              ($event.target as HTMLDetailsElement).open &&
              !advancedPending[id] &&
              (advanced[id] = JSON.stringify(provider, null, 2))
            "
          >
            <summary>
              <span>{{ tr('完整配置 JSON', 'Full configuration JSON') }}</span><Icon name="chevron-down" />
            </summary>
            <textarea class="input code" rows="16" v-model="advanced[id]" @input="advancedPending[id] = true" /><button
              v-if="!isMobile"
              class="btn"
              @click="applyAdvanced(String(id))"
            >
              {{ tr('应用到表单', 'Apply to form') }}
            </button>
          </details>
        </PresetProvider>
        <button type="button" class="provider-add" :disabled="busy" @click="adding = true">
          <span class="provider-add-icon"><Icon name="plus" /></span><span>{{ tr('添加提供商', 'Add provider') }}</span>
        </button>
      </div>
    </section>
  </div>
  <AddProvider v-if="adding" :catalog="catalog" @close="adding = false" @select="addProvider" />
</template>
