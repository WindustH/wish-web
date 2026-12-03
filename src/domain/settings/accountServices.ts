import type { SettingsConfig } from '../../core/configTypes.ts';
import {
  type ConfigCatalog,
  type ExtensionPoolFeatures,
  type CredentialBinding,
  providerCredentialIds,
  applyProviderCredentialIds,
} from '../../core/provider-presets.ts';
import type { SearchPreset, FetchPreset } from '../../core/api/endpoints.ts';
import type { ImagePreset } from '../../core/imageGeneration.ts';
import type { MediaPreset } from '../../core/mediaGeneration.ts';
import type { AccountServiceOption } from './accountServiceTypes.ts';
import { providerName } from '../providers/providerPresentation.ts';
import { uniqueId } from '../../core/util/uniqueId.ts';
import { tr } from '../../core/i18n/tr.ts';
import { webServiceIdentity, webServiceSubtitle } from './webServicePresentation.ts';
import {
  codingPlanAccountPresets,
  codingPlanForService,
  defaultAccount,
  fetchAccountPresets,
} from './accountCompatibility.ts';
import { generationServices } from './generationServices.ts';

export interface ServiceCatalogs {
  models: ConfigCatalog;
  extensionPools?: ExtensionPoolFeatures;
  search: SearchPreset[];
  fetch: FetchPreset[];
  image: ImagePreset[];
  media: MediaPreset[];
}
export interface AccountServiceChoice extends AccountServiceOption {
  add: () => void;
}
export function accountServices(
  config: SettingsConfig,
  accountId: string,
  catalogs: ServiceCatalogs,
): AccountServiceChoice[] {
  const account = config.accounts[accountId];
  if (!account?.preset) return [];
  const ready = (allowed: string[], required: string[] = []) =>
    defaultAccount({ [accountId]: account }, allowed, required) === accountId;
  const linked = (
    providers: Record<string, CredentialBinding & { preset?: string | null }> | undefined,
    preset: string | string[],
  ) =>
    Object.values(providers ?? {}).some(
      (service) =>
        providerCredentialIds(service).includes(accountId) &&
        (Array.isArray(preset) ? preset.includes(service.preset ?? '') : service.preset === preset),
    );
  const choices: AccountServiceChoice[] = [];
  const pooledPresets = new Set<string>();
  for (const [section, family, key] of [
    ['search', 'search', 'search'],
    ['fetch', 'fetch', 'fetch'],
    ['image_generation', 'image', 'image'],
    ['video_generation', 'media', 'video'],
    ['audio_generation', 'media', 'audio'],
    ['audio_transcription', 'media', 'transcription'],
  ] as const) {
    if (!catalogs.extensionPools?.[family]) continue;
    for (const [id, p] of Object.entries(config[section]?.providers ?? {})) {
      const spec = catalogs[family].find((s) => s.id === p.preset);
      const ids = providerCredentialIds(p);
      if (p.preset === 'zai_reader' && account.preset === 'zai_coding_global') continue;
      if (spec && codingPlanForService(spec.id)) {
        const allowed =
          family === 'search' && 'borrows_from' in spec
            ? codingPlanAccountPresets(spec.id, spec.borrows_from)
            : family === 'fetch' && 'account_preset' in spec
              ? fetchAccountPresets(spec.id, spec.account_preset)
              : [];
        if (!allowed?.includes(account.preset) || !ready(allowed, ['api_key'])) continue;
      }
      if (
        !spec ||
        !ids.length ||
        ids.includes(accountId) ||
        !ids.every((id) => config.accounts[id]?.preset === account.preset) ||
        !ready([account.preset], 'required_credentials' in spec ? spec.required_credentials : [])
      )
        continue;
      const identity = webServiceIdentity(spec.id, spec);
      const name = webServiceSubtitle(identity.title, identity.description);
      pooledPresets.add(`${section}:${p.preset}`);
      choices.push({
        key: `pool:${key}:${id}`,
        title: tr(`加入「${id}」账户池`, `Join ${id} account pool`),
        category: name,
        detail: tr('作为备用账户', 'Backup account'),
        initiallySelected: false,
        add() {
          applyProviderCredentialIds(p, [...providerCredentialIds(p), accountId]);
        },
      });
    }
  }
  if (account.preset === 'custom') return choices;
  const model = catalogs.models.presets.find((preset) => preset.id === account.preset);
  const variant = model?.variants[model.protocols[0]!];
  if (model && variant && ready([model.id], model.required_credentials)) {
    const eligible = Object.entries(config.providers).filter(
      ([, p]) =>
        p.preset === model.id &&
        !providerCredentialIds(p).includes(accountId) &&
        providerCredentialIds(p).length &&
        providerCredentialIds(p).every((k) => config.accounts[k]?.preset === model.id),
    );
    const pools = catalogs.models.account_pools ? eligible : [];
    for (const [id, p] of pools)
      choices.push({
        key: `pool:${id}`,
        title: tr(`加入「${p.display_name || id}」账户池`, `Join ${p.display_name || id} account pool`),
        category: tr('模型', 'Models'),
        brand: model.provider,
        detail: tr('作为备用账户；现有会话不变', 'Backup account; existing sessions are kept'),
        initiallySelected: false,
        add() {
          applyProviderCredentialIds(p, [...providerCredentialIds(p), accountId]);
        },
      });
    if (!linked(config.providers, model.id))
      choices.push({
        key: `providers:${model.id}`,
        title: pools.length
          ? tr(
              `新建独立服务 · ${providerName(model.provider)}`,
              `New standalone service · ${providerName(model.provider)}`,
            )
          : providerName(model.provider),
        initiallySelected: !pools.length,
        brand: model.provider,
        category: tr('模型', 'Models'),
        detail: variant.protocol,
        add() {
          if (linked(config.providers, model.id)) return;
          const id = uniqueId(model.id, (key) => key in config.providers);
          config.providers[id] = {
            ...JSON.parse(JSON.stringify(variant)),
            preset: model.id,
            credential_id: accountId,
            api_key: null,
            api_key_env: null,
            refresh_token: null,
            credentials: {},
            credentials_env: {},
          };
        },
      });
  }
  for (const preset of catalogs.search) {
    const codingPlan = codingPlanAccountPresets(preset.id, preset.borrows_from);
    const allowed =
      codingPlan ??
      (preset.borrows_from?.length ? preset.borrows_from : [preset.id === 'jina' ? 'jina_reader' : preset.id]);
    if (
      preset.key === 'none' ||
      preset.base_url_required ||
      !ready(allowed, codingPlan ? ['api_key'] : []) ||
      linked(config.search?.providers, preset.id)
    )
      continue;
    choices.push({
      key: `search:${preset.id}`,
      initiallySelected: !codingPlan && !pooledPresets.has(`search:${preset.id}`),
      title: webServiceIdentity(preset.id, preset).title,
      detail: webServiceIdentity(preset.id, preset).description,
      brand: preset.brand,
      category: tr('网页搜索', 'Web search'),
      add() {
        const section = (config.search ??= { order: [], providers: {} });
        if (linked(section.providers, preset.id)) return;
        const id = uniqueId(preset.id, (key) => key in section.providers);
        section.providers[id] = { preset: preset.id, credential_id: accountId, enabled: true, proxy_enabled: true };
        section.order.push(id);
      },
    });
  }
  for (const preset of catalogs.fetch) {
    // Existing REST reader bindings still work, but new Coding Plan accounts are offered their own service.
    if (preset.id === 'zai_reader' && account.preset === 'zai_coding_global') continue;
    const codingPlan = codingPlanForService(preset.id);
    const allowed = fetchAccountPresets(preset.id, preset.account_preset);
    if (
      preset.key === 'none' ||
      !ready(allowed, codingPlan ? ['api_key'] : []) ||
      linked(config.fetch?.providers, preset.id)
    )
      continue;
    choices.push({
      key: `fetch:${preset.id}`,
      initiallySelected: !codingPlan && !pooledPresets.has(`fetch:${preset.id}`),
      title: webServiceIdentity(preset.id, preset).title,
      detail: webServiceIdentity(preset.id, preset).description,
      brand: preset.brand,
      category: tr('网页读取', 'Web fetch'),
      add() {
        const section = (config.fetch ??= { order: [], providers: {} });
        if (linked(section.providers, preset.id)) return;
        const id = uniqueId(preset.id, (key) => key in section.providers);
        section.providers[id] = { preset: preset.id, credential_id: accountId, enabled: true, proxy_enabled: true };
        section.order.push(id);
      },
    });
  }
  for (const group of generationServices(catalogs.image)) {
    const preset = group.defaultPreset;
    const ids = group.presets.map((p) => p.id);
    if (!ready(preset.account_presets, preset.required_credentials) || linked(config.image_generation?.providers, ids))
      continue;
    choices.push({
      key: `image_generation:${preset.id}`,
      initiallySelected: !ids.some((id) => pooledPresets.has(`image_generation:${id}`)),
      title: group.name,
      brand: preset.brand,
      detail: preset.model,
      category: tr('图片生成', 'Image generation'),
      add() {
        const section = (config.image_generation ??= { order: [], providers: {} });
        if (linked(section.providers, ids)) return;
        const id = uniqueId(preset.id, (key) => key in section.providers);
        section.providers[id] = {
          preset: preset.id,
          credential_id: accountId,
          model: preset.model,
          enabled: true,
          proxy_enabled: true,
          parameters: {},
        };
        section.order.push(id);
      },
    });
  }
  for (const family of generationServices(catalogs.media)) {
    const preset = family.defaultPreset;
    const ids = family.presets.map((p) => p.id);
    const group =
      preset.kind === 'video'
        ? 'video_generation'
        : preset.kind === 'transcription'
          ? 'audio_transcription'
          : 'audio_generation';
    if (!ready(preset.account_presets, preset.required_credentials) || linked(config[group]?.providers, ids)) continue;
    choices.push({
      key: `${group}:${preset.id}`,
      initiallySelected: !ids.some((id) => pooledPresets.has(`${group}:${id}`)),
      title: family.name,
      brand: preset.brand,
      detail: preset.model,
      category:
        preset.kind === 'video'
          ? tr('视频生成', 'Video generation')
          : preset.kind === 'transcription'
            ? tr('语音转写', 'Transcription')
            : tr('音频生成', 'Audio generation'),
      add() {
        const section = (config[group] ??= { order: [], providers: {} });
        if (linked(section.providers, ids)) return;
        const id = uniqueId(preset.id, (key) => key in section.providers);
        section.providers[id] = {
          preset: preset.id,
          credential_id: accountId,
          model: preset.model,
          enabled: true,
          proxy_enabled: true,
          parameters: { ...preset.defaults },
        };
        section.order.push(id);
      },
    });
  }
  return choices;
}
