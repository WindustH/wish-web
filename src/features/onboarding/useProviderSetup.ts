import { computed, onScopeDispose, ref, shallowRef, type UnwrapNestedRefs } from 'vue';
import type { ConfigCatalog, ProviderConfig } from '../../core/provider-presets.ts';
import { isApiError } from '../../core/api/client.ts';
import { errorText } from '../../core/errors.ts';
import { providerReady } from '../../core/providerReadiness.ts';
import { readDraftCatalogModels } from '../../core/provider-catalog.ts';
import { tr } from '../../core/i18n/tr.ts';
import { showError } from '../../ui/errorDialog.ts';
import { uniqueId } from '../../core/util/uniqueId.ts';
import { REDACTED, secretText, readSecret, writeCredential } from '../../core/secretRef.ts';
import {
  configSnapshot,
  providerPresets,
  searchPresets,
  fetchPresets,
  type SearchPreset,
  type FetchPreset,
} from '../../core/api/endpoints.ts';
import { saveConfigEdits } from '../../core/configEdits.ts';
import { bus } from '../../core/bus.ts';
import {
  codingPlanAccountPresets,
  codingPlanForAccount,
  fetchAccountPresets,
  hasAccountCredentials,
} from '../../domain/settings/accountCompatibility.ts';
import { presetProfile } from '../providers/preset-profile.ts';

// The first-run setup, in three steps: the provider, its credentials, then the model new sessions
// start with, chosen from the provider's own catalog once the credentials can read it. Nothing is
// saved before the last step, except what a ChatGPT sign-in must save to sign in. A preview walks
// the same steps against the real catalog and saves nothing.

export type SetupStep = 'provider' | 'auth' | 'model';
export const SETUP_STEPS: SetupStep[] = ['provider', 'auth', 'model'];
/** A model to choose: from the catalog, or one the preset or configuration names. */
export interface SetupModel {
  id: string;
  name?: string;
  context_window?: number | null;
  tag?: 'recommended' | 'configured';
}
/** What the catalog read gave: models, none to give (the provider has no catalog), or a failure. */
type CatalogState = 'idle' | 'loading' | 'ready' | 'none' | 'failed';

// Laid out as the OpenAI-compatible presets are: the address ends in /v1 and paths follow it, so the
// model list of such a service is tried too.
const customProvider = (): ProviderConfig => ({
  enabled: true,
  protocol: 'compatible_chat',
  base_url: '',
  path: '/chat/completions',
  auth: 'bearer',
  models: {},
  model_list: 'openai_models',
  model_list_path: '/models',
  credentials: {},
  credentials_env: {},
  headers: {},
  proxy_enabled: true,
});
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const filled = (value?: string | null) => !!value?.trim();
// Credentials asked for beside the key, by how the provider signs its requests.
const SIG_V4 = ['region', 'access_key_id', 'secret_access_key', 'session_token'];
const OPTIONAL = new Set(['session_token']);
// A catalog the provider cannot be asked for is no failure: the model is entered by hand.
const noCatalog = (cause: unknown) =>
  isApiError(cause, 'provider.model_catalog_not_configured', 400) ||
  isApiError(cause, 'provider.model_catalog_unsupported', 501);

export function useProviderSetup({ preview = false } = {}) {
  const snapshot = shallowRef<any>();
  const catalog = shallowRef<ConfigCatalog>({ presets: [] });
  const loading = ref(true),
    saving = ref(false),
    error = ref('');
  const step = ref<SetupStep>('provider');
  const enableSearch = ref(false),
    enableFetch = ref(false);
  const searchCatalog = shallowRef<SearchPreset[]>([]);
  const fetchCatalog = shallowRef<FetchPreset[]>([]);
  const networkServices = computed<{ search?: string; fetch?: string } | undefined>(() => {
    const preset = provider.value.preset ?? '';
    const plan = codingPlanForAccount(preset);
    if (plan) {
      // Do not change the service choices for an already-configured model provider.
      if (existing.value) return;
      const accountId = provider.value.credential_id;
      const account = accountId ? snapshot.value.config.accounts?.[accountId] : undefined;
      if (accountId && (account?.preset !== preset || !hasAccountCredentials(account, ['api_key']))) return;
      const search = searchCatalog.value.find((row) => row.id === plan.search);
      const fetch = fetchCatalog.value.find((row) => row.id === plan.fetch);
      const canSearch = search && codingPlanAccountPresets(search.id, search.borrows_from)?.includes(preset);
      const canFetch = fetch && fetchAccountPresets(fetch.id, fetch.account_preset).includes(preset);
      if (!canSearch && !canFetch) return;
      return { search: canSearch ? plan.search : undefined, fetch: canFetch ? plan.fetch : undefined };
    }
    return (
      {
        deepseek: { search: 'deepseek_search', fetch: 'deepseek_fetch' },
        zai_global: { search: 'zai_search', fetch: 'zai_reader' },
        openai_codex: { search: 'openai_codex_search', fetch: 'codex_fetch' },
      } as Record<string, { search: string; fetch: string }>
    )[preset];
  });
  const choice = ref(''),
    id = ref(''),
    model = ref('');
  const provider = ref<ProviderConfig>(customProvider());
  // The models the chosen preset or configured provider names, offered first.
  const named = shallowRef<SetupModel[]>([]);
  const models = shallowRef<SetupModel[]>([]);
  const catalogState = ref<CatalogState>('idle');
  const verifying = ref(false),
    verifyFailed = ref(false),
    signedIn = ref(false);
  const preset = computed(() => catalog.value.presets.find((item) => item.id === provider.value.preset));
  const profile = computed(() => (preset.value ? presetProfile(preset.value) : undefined));
  const existing = computed(() => choice.value.startsWith('existing:'));
  const custom = computed(() => choice.value === 'custom');
  const usesKey = computed(() => !['none', 'sig_v4'].includes(provider.value.auth));
  const credentialFields = computed(() => [
    ...new Set([...(preset.value?.required_credentials ?? []), ...(provider.value.auth === 'sig_v4' ? SIG_V4 : [])]),
  ]);
  const optionalCredential = (field: string) =>
    OPTIONAL.has(field) || !!preset.value?.optional_credentials.includes(field);
  let controller: AbortController | undefined;
  let generation = 0;
  let verification: AbortController | undefined;
  function cancelVerification() {
    verification?.abort();
    verification = undefined;
    verifying.value = false;
  }

  function choose(value: string) {
    cancelVerification();
    choice.value = value;
    enableSearch.value = enableFetch.value = false;
    const configured = value.startsWith('existing:') ? value.slice(9) : undefined;
    const shared = value.startsWith('account:') ? snapshot.value.config.accounts?.[value.slice(8)] : undefined;
    const selected = catalog.value.presets.find(
      (item) => `preset:${item.id}` === value || (shared && item.id === shared.preset),
    );
    provider.value = structuredClone(
      configured
        ? snapshot.value.config.providers[configured]
        : selected
          ? selected.variants[selected.protocols[0]!]
          : customProvider(),
    );
    if (shared) provider.value.credential_id = value.slice(8);
    provider.value.enabled = true;
    provider.value.models ??= {};
    provider.value.credentials ??= {};
    provider.value.credentials_env ??= {};
    provider.value.headers ??= {};
    id.value = configured ?? selected?.id ?? 'custom';
    if (!configured) id.value = uniqueId(id.value, (taken) => taken in snapshot.value.config.providers);
    named.value = Object.keys(provider.value.models).map((model) => ({
      id: model,
      tag: configured ? 'configured' : 'recommended',
    }));
    model.value =
      configured && configured === snapshot.value.config.defaults.provider
        ? (snapshot.value.config.defaults.model ?? '')
        : '';
    models.value = [];
    catalogState.value = 'idle';
    verifyFailed.value = false;
    signedIn.value = configured ? filled(provider.value.refresh_token) : false;
    error.value = '';
    step.value = 'auth';
  }

  async function load() {
    cancelVerification();
    controller?.abort();
    controller = new AbortController();
    const own = ++generation;
    loading.value = true;
    error.value = '';
    try {
      const [config, presets, search, fetch] = await Promise.allSettled([
        preview
          ? Promise.resolve({ config: { defaults: {}, providers: {}, accounts: {} } })
          : configSnapshot({ signal: controller.signal }),
        providerPresets({ signal: controller.signal }),
        searchPresets({ signal: controller.signal }),
        fetchPresets({ signal: controller.signal }),
      ]);
      if (own !== generation) return;
      if (config.status === 'rejected') throw config.reason;
      snapshot.value = config.value;
      catalog.value = presets.status === 'fulfilled' ? presets.value : { presets: [] };
      searchCatalog.value = search.status === 'fulfilled' ? search.value.presets : [];
      fetchCatalog.value = fetch.status === 'fulfilled' ? fetch.value.presets : [];
      step.value = 'provider';
    } catch (cause) {
      if (own === generation) error.value = errorText(cause);
    } finally {
      if (own === generation) loading.value = false;
    }
  }

  // Keep the marker from the saved provider, not the editable draft: typing and then
  // clearing a replacement must restore the original secret, even after an env reference.
  function stored(field?: string) {
    const saved = existing.value ? snapshot.value?.config.providers[choice.value.slice(9)] : undefined;
    return (field ? saved?.credentials?.[field] : saved?.api_key) === REDACTED;
  }
  function setSecret(text: string, field?: string) {
    const kept = stored(field) ? REDACTED : null;
    if (field) writeCredential(provider.value.credentials, provider.value.credentials_env, field, text, kept);
    else {
      const { value, env } = readSecret(text, kept);
      provider.value.api_key_env = env;
      provider.value.api_key = value;
    }
  }
  function secretValue(field?: string) {
    return field
      ? secretText(provider.value.credentials[field], provider.value.credentials_env[field])
      : secretText(provider.value.api_key, provider.value.api_key_env);
  }

  const validUrl = (text: string) => {
    try {
      return ['http:', 'https:'].includes(new URL(text.trim()).protocol);
    } catch {
      return false;
    }
  };
  /** Why the credentials cannot be checked yet, or nothing when they can. */
  const authMissing = computed(() => {
    if (preview) return '';
    const current = provider.value;
    if (!validUrl(current.base_url))
      return tr(
        '填写以 http:// 或 https:// 开头的服务地址。',
        'Enter a service address starting with http:// or https://.',
      );
    if (!filled(id.value)) return tr('填写提供商 ID。', 'Enter a provider ID.');
    if (
      usesKey.value &&
      !current.credential_id &&
      !signedIn.value &&
      !filled(current.api_key) &&
      !filled(current.api_key_env)
    )
      return tr('填写密钥后继续。', 'Enter the key to continue.');
    const missing =
      !current.credential_id &&
      credentialFields.value.find(
        (field) =>
          !optionalCredential(field) && !filled(current.credentials[field]) && !filled(current.credentials_env[field]),
      );
    return missing ? tr(`填写 ${missing} 后继续。`, `Enter ${missing} to continue.`) : '';
  });

  // The models to offer: those the preset or configuration names first, then the catalog's, newest first.
  function offer(read: any[]) {
    const byId = new Map(read.map((item) => [item.id, item]));
    const first = named.value.map((item) => ({
      ...item,
      name: byId.get(item.id)?.display_name ?? undefined,
      context_window: byId.get(item.id)?.context_window,
    }));
    const rest = read
      .filter((item) => !named.value.some((entry) => entry.id === item.id))
      .sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0) || a.id.localeCompare(b.id))
      .map((item) => ({
        id: item.id,
        name: item.display_name && item.display_name !== item.id ? item.display_name : undefined,
        context_window: item.context_window,
      }));
    return [...first, ...rest];
  }
  /** Reads the catalog with the credentials entered, which also checks them; on success, moves on. */
  async function verify() {
    if (authMissing.value || verifying.value) return;
    if (preview) {
      models.value = named.value.length
        ? named.value
        : [{ id: 'example-model', name: tr('示例模型', 'Example model') }];
      catalogState.value = 'ready';
      step.value = 'model';
      return;
    }
    const attempt = new AbortController();
    verification = attempt;
    verifying.value = true;
    verifyFailed.value = false;
    catalogState.value = 'loading';
    try {
      const read = provider.value.model_list_path
        ? await readDraftCatalogModels(id.value.trim(), plain(provider.value), attempt.signal)
        : null;
      if (attempt.signal.aborted) return;
      models.value = offer(read ?? []);
      catalogState.value = read ? 'ready' : 'none';
      step.value = 'model';
    } catch (cause) {
      if (attempt.signal.aborted) return;
      if (noCatalog(cause)) {
        models.value = offer([]);
        catalogState.value = 'none';
        step.value = 'model';
        return;
      }
      catalogState.value = 'failed';
      verifyFailed.value = true;
      showError({
        title: tr('无法用这些凭据读取模型列表', 'Could not read the model list with these credentials'),
        error: cause,
        hint: tr(
          '请检查密钥和服务地址。如果确定无误，也可以跳过检查，手动填写模型。',
          'Check the key and the service address. If they are right, skip the check and enter a model by hand.',
        ),
      });
    } finally {
      if (verification === attempt) {
        verification = undefined;
        verifying.value = false;
      }
    }
  }
  /** Moves on without a catalog: the model is entered by hand. */
  function skipVerify() {
    cancelVerification();
    models.value = offer([]);
    step.value = 'model';
  }

  // The configuration with the chosen provider in it, and with it as the default when a model is given.
  function configWith(selectedModel?: string) {
    const name = id.value.trim();
    const current = plain(provider.value);
    current.base_url = current.base_url.trim();
    current.path = current.path.trim();
    if (name in snapshot.value.config.providers && choice.value !== `existing:${name}`)
      throw new Error(tr('提供商 ID 已存在。', 'Provider ID already exists.'));
    const config = structuredClone(snapshot.value.config);
    if (selectedModel) {
      current.models[selectedModel] ??= {};
      config.defaults.provider = name;
      config.defaults.model = selectedModel;
      config.defaults.reasoning = { ...config.defaults.reasoning, effort: null };
    }
    if (selectedModel && networkServices.value) {
      // Save both services against the same account reference as the new model service.
      config.accounts ??= {};
      let accountId = current.credential_id;
      if (!accountId) {
        accountId = uniqueId(`model-${name}`, (id) => id in config.accounts);
        config.accounts[accountId] = {
          name: current.display_name || name,
          preset: current.preset,
          api_key: current.api_key,
          api_key_env: current.api_key_env,
          refresh_token: current.refresh_token,
          expires_at: current.expires_at,
          credentials: current.credentials,
          credentials_env: current.credentials_env,
          proxy_enabled: current.proxy_enabled,
        };
        current.credential_id = accountId;
        current.api_key = null;
        current.api_key_env = null;
        current.refresh_token = null;
        current.credentials = {};
        current.credentials_env = {};
      }
      for (const [kind, enabled] of [
        ['search', enableSearch.value],
        ['fetch', enableFetch.value],
      ] as const) {
        const service = networkServices.value[kind];
        if (!enabled || !service) continue;
        config[kind] ??= { order: [], providers: {} };
        const sid = uniqueId(service, (id) => id in config[kind].providers);
        config[kind].providers[sid] = {
          preset: service,
          enabled: true,
          credential_id: accountId,
          proxy_enabled: current.proxy_enabled ?? true,
        };
        config[kind].order.push(sid);
      }
    }
    config.providers[name] = current;
    return config;
  }

  async function save() {
    if (!snapshot.value || saving.value) return false;
    error.value = '';
    const selectedModel = model.value.trim();
    try {
      if (!selectedModel) throw new Error(tr('请选择或填写一个模型。', 'Choose or enter a model.'));
      if (preview) return true;
      const config = configWith(selectedModel);
      if (!providerReady(config.providers[id.value.trim()], selectedModel))
        throw new Error(tr('请填写完整的连接地址和认证信息。', 'Complete the connection and credentials.'));
      saving.value = true;
      snapshot.value = await saveConfigEdits(snapshot.value, config, { signal: controller?.signal });
      bus.emit('configuration.changed', {});
      return true;
    } catch (cause) {
      error.value = errorText(cause);
      showError({ title: tr('保存失败', 'Could not save'), error: cause });
      return false;
    } finally {
      saving.value = false;
    }
  }

  /** Saves the provider without making it the default, so the server can sign it in. */
  async function saveForSignIn() {
    if (preview || !snapshot.value) return false;
    try {
      snapshot.value = await saveConfigEdits(snapshot.value, configWith(), { signal: controller?.signal });
      bus.emit('configuration.changed', {});
      choice.value = `existing:${id.value.trim()}`;
      return true;
    } catch (cause) {
      showError({ title: tr('保存失败', 'Could not save'), error: cause });
      return false;
    }
  }
  /** After a subscription sign-in: takes the provider as saved, with its tokens, and reads its catalog. */
  async function signedInWithAccount() {
    const signal = controller?.signal;
    try {
      snapshot.value = await configSnapshot({ signal });
      const saved = snapshot.value.config.providers[id.value.trim()];
      if (saved) provider.value = { ...structuredClone(saved), enabled: true };
      signedIn.value = true;
      await verify();
    } catch (cause) {
      if (!signal?.aborted) showError({ title: tr('无法读取配置', 'Could not read the configuration'), error: cause });
    }
  }

  void load();
  onScopeDispose(() => {
    cancelVerification();
    generation++;
    controller?.abort();
  });
  return {
    enableSearch,
    enableFetch,
    networkServices,
    preview,
    snapshot,
    catalog,
    loading,
    saving,
    error,
    step,
    choice,
    id,
    model,
    provider,
    preset,
    profile,
    existing,
    custom,
    usesKey,
    credentialFields,
    optionalCredential,
    authMissing,
    models,
    named,
    catalogState,
    verifying,
    verifyFailed,
    signedIn,
    choose,
    load,
    save,
    setSecret,
    secretValue,
    stored,
    verify,
    skipVerify,
    saveForSignIn,
    signedInWithAccount,
  };
}
export type ProviderSetup = ReturnType<typeof useProviderSetup>;
/** The setup as the step pages hold it: `reactive`, so its refs read without `.value`. */
export type SetupState = UnwrapNestedRefs<ProviderSetup>;
