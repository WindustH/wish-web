import { computed, inject } from 'vue';
import { configDraftKey } from './useConfigDraft.ts';
import { webServiceIdentity, webServiceSubtitle } from '../../domain/settings/webServicePresentation.ts';
import {
  codingPlanAccountPresets,
  codingPlanForService,
  fetchAccountPresets,
} from '../../domain/settings/accountCompatibility.ts';
import { providerName, presetBrand, presetDescription } from '../../domain/providers/providerPresentation.ts';
import { providerPriority } from '../../domain/providers/catalogOrder.ts';
import { tr } from '../../core/i18n/tr.ts';

export interface AccountPreset {
  id: string;
  name: string;
  brand?: string;
  description: string;
  fields: string[];
}

// Use the catalog's brand before inferring one from the account preset's ID.
export function accountPresetBrand(catalog: readonly AccountPreset[], preset?: string | null) {
  return catalog.find((p) => p.id === preset)?.brand || presetBrand(preset ?? '');
}

// Account types describe credentials, not model endpoints. Services using the same
// platform reuse its type; keyless services do not introduce an account.
export const searchAccountPreset = (id: string) => (id === 'jina' ? 'jina_reader' : id);

export function useAccountCatalog() {
  const { catalog, searchCatalog, fetchCatalog, imageCatalog, mediaCatalog } = inject(configDraftKey)!;
  return computed(() => {
    const entries = new Map<string, AccountPreset>();
    for (const p of [...catalog.value.presets].sort(
      (a, b) => providerPriority(a.provider) - providerPriority(b.provider),
    )) {
      entries.set(p.id, {
        id: p.id,
        name: providerName(p.provider),
        brand: p.provider,
        description: presetDescription(p),
        fields: [...new Set([...p.required_credentials, ...p.optional_credentials])],
      });
    }
    for (const p of searchCatalog.value) {
      if (p.key === 'none') continue;
      const borrowed = codingPlanAccountPresets(p.id, p.borrows_from) ?? p.borrows_from;
      if (borrowed?.length || codingPlanForService(p.id)) {
        for (const id of borrowed ?? []) {
          const existing = entries.get(id);
          if (existing) existing.description += ` · ${tr('网页搜索', 'Web search')}`;
        }
        continue;
      }
      const id = searchAccountPreset(p.id);
      entries.set(id, {
        id,
        name: webServiceIdentity(p.id, p).title,
        brand: p.brand,
        description: webServiceSubtitle(webServiceIdentity(p.id, p).description, tr('网页搜索', 'Web search')),
        fields: [],
      });
    }
    for (const p of fetchCatalog.value) {
      if (p.key === 'none') continue;
      const ids = fetchAccountPresets(p.id, p.account_preset);
      for (const id of ids.length || codingPlanForService(p.id) ? ids : [p.id]) {
        const existing = entries.get(id);
        if (existing) {
          existing.description += ` · ${tr('网页读取', 'Web fetch')}`;
        } else
          entries.set(id, {
            id,
            name: webServiceIdentity(p.id, p).title,
            brand: p.brand ?? (p.id === 'jina_reader' ? 'Jina' : undefined),
            description: webServiceSubtitle(webServiceIdentity(p.id, p).description, tr('网页读取', 'Web fetch')),
            fields: [],
          });
      }
    }
    for (const p of imageCatalog?.value ?? []) {
      for (const id of p.account_presets) {
        if (id === 'custom') continue;
        const existing = entries.get(id);
        if (!existing)
          entries.set(id, {
            id,
            name: presetBrand(id) ?? providerName(p.brand),
            brand: id === 'volcengine_visual' ? 'Volcengine Visual' : p.brand,
            description: tr('图片生成', 'Image generation'),
            fields: [...new Set([...(p.required_credentials ?? []), ...(p.optional_credentials ?? [])])],
          });
        else if (!existing.description.includes(tr('图片生成', 'Image generation')))
          existing.description += ` · ${tr('图片生成', 'Image generation')}`;
      }
    }
    for (const p of mediaCatalog?.value ?? []) {
      const label =
        p.kind === 'video'
          ? tr('视频生成', 'Video generation')
          : p.kind === 'transcription'
            ? tr('语音转写', 'Transcription')
            : tr('音频生成', 'Audio generation');
      for (const id of p.account_presets) {
        if (id === 'custom') continue;
        const existing = entries.get(id);
        if (!existing)
          entries.set(id, {
            id,
            name: presetBrand(id) ?? providerName(p.brand),
            brand: p.brand,
            description: label,
            fields: [...new Set([...(p.required_credentials ?? []), ...(p.optional_credentials ?? [])])],
          });
        else if (!existing.description.includes(label)) existing.description += ` · ${label}`;
      }
    }
    return [...entries.values()].map((entry) => ({
      ...entry,
      fields: entry.fields.filter((field) => field !== 'api_key'),
    }));
  });
}
