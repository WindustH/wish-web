import { inject, ref, watch } from 'vue';
import { configDraftKey } from './useConfigDraft.ts';
import { get } from '../../core/api/client.ts';
import { type ExtensionPoolStatus } from '../../core/api/types.ts';
import {
  type CredentialBinding,
  type ExtensionPoolFeatures,
  providerCredentialIds,
} from '../../core/provider-presets.ts';
import { cooldownMinutes } from '../../core/util/cooldown.ts';
import { tr } from '../../core/i18n/tr.ts';
/** Read status only from the local Core. Older Cores must not receive unsupported requests. */
export function useExtensionSummary(family: keyof ExtensionPoolFeatures, path?: () => string) {
  const config = inject(configDraftKey);
  const now = ref(Date.now());
  const rows = ref<Record<string, ExtensionPoolStatus>>({});
  watch(
    () => config?.extensionPools?.value[family] && (path?.() ?? 'search'),
    (endpoint, _, cleanup) => {
      if (!endpoint) return;
      let active = true,
        loading = false;
      async function refresh() {
        now.value = Date.now();
        if (!path || loading) return;
        loading = true;
        try {
          const result: { providers: ExtensionPoolStatus[] } = await get(`/${endpoint}`);
          if (active) rows.value = Object.fromEntries(result.providers.map((p) => [p.id, p]));
        } catch {
          /* Optional observability: never block editing. */
        } finally {
          loading = false;
        }
      }
      rows.value = {};
      void refresh();
      const timer = setInterval(refresh, 30000);
      cleanup(() => {
        active = false;
        clearInterval(timer);
      });
    },
    { immediate: true },
  );
  return (id: string, binding: CredentialBinding, fallback: string, model?: string, status?: ExtensionPoolStatus) => {
    const ids = providerCredentialIds(binding);
    const first = ids[0];
    const name = first
      ? (config?.draft.value.accounts[first]?.name || (family === 'search' ? first.replace(/^model-/, '') : first)) +
        (ids.length > 1 ? ` +${ids.length - 1}` : '')
      : fallback;
    const deadline = Math.min(
      ...((status ?? rows.value[id])?.accounts ?? []).map((a) => a.cooldown_until ?? 0).filter((t) => t > now.value),
    );
    const min = cooldownMinutes(deadline, now.value);
    return [name, model, Number.isFinite(deadline) ? tr(`冷却中 · 约 ${min} 分钟`, `Cooling down · ~${min} min`) : '']
      .filter(Boolean)
      .join(' · ');
  };
}
