// Provider-facing catalog, account and sign-in resources. The old endpoints module re-exports these for callers that need multiple resources.
import { get, post } from './client.ts';
import { providerView, type ProviderView } from './projections.ts';
import type { ProviderConfig } from '../provider-presets.ts';
import type { BrowserLogin, CopilotDeviceCode, CopilotLogin, EndpointOptions, ModelCatalogSource } from './types.ts';
import { WebError } from '../errors.ts';

// Providers.
export interface AccountLabel {
  id: string;
  name: string;
}
export const providerConfigs = async (
  opts?: EndpointOptions,
): Promise<{ providers: ProviderView[]; accounts?: AccountLabel[] }> => {
  const { items, accounts } = await get('/providers', opts);
  return { providers: items.map(providerView), accounts };
};
const catalogPage = (result: any) => ({
  ...result,
  models: result.items.map((m: any) => ({ ...m, display_name: m.name, allowed_for_provider: true })),
});
export const providerModels = async (id: string, opts?: EndpointOptions) =>
  catalogPage(await get(`/providers/${encodeURIComponent(id)}/models`, opts));
/** A catalog page of a provider as a form holds it, saved or not; secrets it shows redacted are the
 *  saved provider's of that id. */
export const providerDraftModels = async (
  id: string,
  provider: ProviderConfig,
  cursor?: string,
  opts?: EndpointOptions,
  accounts?: Record<string, unknown>,
) => catalogPage(await post('/provider-draft/models', { id, provider, cursor, accounts }, opts));
/** Every page of a model catalog, in order. A cursor the catalog repeats is an error, so a malformed
 *  one cannot keep a caller in an endless loop. */
async function* catalogPages(id: string, read: (cursor?: string) => Promise<any>, signal?: AbortSignal) {
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await read(cursor);
    yield page;
    cursor = page.next_cursor;
    if (cursor) {
      if (cursors.has(cursor))
        throw new WebError('web.catalog_cursor_repeated', `Model catalog repeated a cursor: ${id}`);
      cursors.add(cursor);
    }
  } while (cursor);
}
export const providerCatalogPages = (id: string, opts?: EndpointOptions) =>
  catalogPages(id, (cursor) => providerModels(id, { ...opts, query: { cursor } }), opts?.signal);
export const providerDraftCatalogPages = (
  id: string,
  provider: ProviderConfig,
  opts?: EndpointOptions,
  accounts?: Record<string, unknown>,
) => catalogPages(id, (cursor) => providerDraftModels(id, provider, cursor, opts, accounts), opts?.signal);
/** Refuses a model the provider does not offer: not configured, and not in its catalog when it has one. */
export async function requireAvailableModel(
  provider: ModelCatalogSource | null | undefined,
  id: string,
  draft?: { provider: ProviderConfig; accounts?: Record<string, unknown> },
): Promise<Record<string, any>> {
  if (!provider)
    throw new WebError('web.model_provider_required', 'Choose an existing provider before selecting a model.');
  const configured = provider.models?.[id];
  if (configured?.custom_model_id) return configured;
  if (provider.model_list) {
    try {
      for await (const page of draft
        ? providerDraftCatalogPages(provider.id, draft.provider, undefined, draft.accounts)
        : providerCatalogPages(provider.id)) {
        const model = page.items?.find((model: { id: string }) => model.id === id);
        if (model) return { ...model, ...configured };
      }
    } catch (error) {
      // Keep already-configured models usable while an upstream catalog is unavailable.
      if (configured && error && typeof error === 'object' && 'status' in error) return configured;
      throw error;
    }
  } else if (configured) return configured;
  throw new WebError(
    'web.model_unavailable',
    `Model ID "${id}" is unavailable for provider "${provider.id}". Use the exact upstream ID.`,
  );
}
// The provider's account reading (balance, plan windows), in the server's AccountState shape.
export const providerAccount = (id: string, opts?: EndpointOptions): Promise<unknown> =>
  get(`/providers/${encodeURIComponent(id)}/account`, opts);
export type BrowserLoginKind = 'chatgpt' | 'google';
const browserLogin = (provider: string, kind: BrowserLoginKind) =>
  `/providers/${encodeURIComponent(provider)}/${kind}-login`;
export const browserLoginStart = (
  provider: string,
  kind: BrowserLoginKind,
  opts?: EndpointOptions,
): Promise<{ authorization_url: string }> => post(browserLogin(provider, kind), {}, opts);
export const browserLoginStatus = (
  provider: string,
  kind: BrowserLoginKind,
  opts?: EndpointOptions,
): Promise<BrowserLogin> => get(browserLogin(provider, kind), opts);
export const browserLoginComplete = (
  provider: string,
  kind: BrowserLoginKind,
  callbackUrl: string,
  opts?: EndpointOptions,
) => post(`${browserLogin(provider, kind)}/complete`, { callback_url: callbackUrl }, opts);
const copilotLogin = (provider: string) => `/providers/${encodeURIComponent(provider)}/copilot-login`;
export const copilotLoginStart = (provider: string, opts?: EndpointOptions): Promise<CopilotDeviceCode> =>
  post(copilotLogin(provider), {}, opts);
export const copilotLoginStatus = (provider: string, opts?: EndpointOptions): Promise<CopilotLogin> =>
  get(copilotLogin(provider), opts);
