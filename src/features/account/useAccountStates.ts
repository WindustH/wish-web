// The status page reads all services. The sidebar only needs the first usable
// account in display order; both consume the same scope- and binding-keyed readings.
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';
import { providerAccount, providerConfigs } from '../../core/api/providers.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { getConnectionScope } from '../../core/connectionScope.ts';
import { peekCached, readCached, writeCached } from '../../core/util/responseCache.ts';
import { firstRank, firstReading } from './accountDisplay.ts';
import type { AccountState } from './accountState.ts';

export interface AccountRow {
  id: string;
  brand?: string | null;
  label?: string;
  bindings?: { id: string; name: string; rank: number }[];
  state?: AccountState;
  checkedAt?: number;
  error?: string;
  loading: boolean;
}
interface CachedReading {
  state: AccountState;
  checkedAt: number;
}

type ProviderSummary = Pick<AccountRow, 'id' | 'brand' | 'label' | 'bindings'> & { meters: boolean };
const cacheKey = (row: AccountRow | ProviderSummary) =>
  `account-state:${JSON.stringify([row.id, row.bindings?.map((b) => b.id)])}`;
const PROVIDERS_KEY = 'account-providers-v2';
export const SIDEBAR_TTL = 5 * 60_000;
// A manual refresh (including a retry) also updates the mounted sidebar.
const changed = shallowRef<{ key: string }>();

export function useAccountStates(sidebar = false) {
  const rows = ref<AccountRow[]>([]);
  const loading = shallowRef(false);
  const error = shallowRef('');
  let controller: AbortController | undefined;
  function cancel() {
    controller?.abort();
    controller = undefined;
    loading.value = false;
    for (const row of rows.value) row.loading = false;
  }
  onScopeDispose(cancel);
  watch(
    getConnectionScope,
    () => {
      cancel();
      rows.value = [];
      error.value = '';
    },
    { flush: 'sync' },
  );
  if (sidebar)
    watch(
      changed,
      (event) => {
        if (!event) return;
        const row = rows.value.find((r) => cacheKey(r) === event.key);
        const reading = peekCached<CachedReading>(event.key);
        if (row && reading) Object.assign(row, reading, { error: undefined });
      },
      { flush: 'sync' },
    );

  function show(providers: ProviderSummary[]) {
    rows.value = providers
      .filter((p) => !sidebar || p.meters)
      .map((item) => ({
        ...item,
        ...peekCached<CachedReading>(cacheKey(item)),
        loading: !sidebar,
      }));
  }

  async function refresh() {
    controller?.abort();
    const own = (controller = new AbortController());
    loading.value = true;
    error.value = '';
    const cached = peekCached<ProviderSummary[]>(PROVIDERS_KEY) ?? (await readCached<ProviderSummary[]>(PROVIDERS_KEY));
    if (own.signal.aborted) return;
    if (cached && !rows.value.length) show(cached);
    for (const row of rows.value) {
      if (!row.state) {
        const reading = await readCached<CachedReading>(cacheKey(row));
        if (own.signal.aborted) return;
        if (reading) Object.assign(row, reading);
      }
    }
    try {
      const { providers, accounts = [] } = await providerConfigs({ signal: own.signal });
      if (own.signal.aborted) return;
      const labels = new Map(accounts.map((a, rank) => [a.id, { ...a, rank }]));
      const summary: ProviderSummary[] = providers
        .filter((item) => item.enabled && (item.account_state || (item.credential_ids?.length ?? 0) > 1))
        .map((item) => ({
          id: item.id,
          label: item.display_name || item.brand || item.id,
          brand: item.brand,
          meters: !!item.account_state,
          bindings: (item.credential_ids ?? []).map(
            (id) => labels.get(id) ?? { id, name: '', rank: Number.MAX_SAFE_INTEGER },
          ),
        }));
      writeCached(PROVIDERS_KEY, summary);
      show(summary);
    } catch (cause) {
      if (own.signal.aborted) return;
      error.value = describeError(cause).message;
      loading.value = false;
      for (const row of rows.value) row.loading = false;
      return;
    }
    if (sidebar) {
      // A pool can span other services in display order. A readable later member
      // must not hide a higher-priority singleton whose service has not been read.
      let best: number | undefined;
      for (const row of [...rows.value].sort((a, b) => firstRank(a) - firstRank(b))) {
        if (best !== undefined && firstRank(row) >= best) break;
        if (!row.checkedAt || Date.now() - row.checkedAt >= SIDEBAR_TTL) await readRow(row, own.signal);
        if (own.signal.aborted) return;
        const picked = firstReading([row]);
        if (picked) best = Math.min(best ?? Infinity, picked.rank);
      }
    } else await Promise.all(rows.value.map((row) => readRow(row, own.signal)));
    if (!own.signal.aborted) loading.value = false;
  }

  async function readRow(row: AccountRow, signal: AbortSignal) {
    row.loading = true;
    try {
      const state = (await providerAccount(row.id, { signal })) as AccountState;
      if (signal.aborted) return;
      const reading: CachedReading = { state, checkedAt: Date.now() };
      writeCached(cacheKey(row), reading);
      Object.assign(row, reading, { error: undefined });
      if (!sidebar) changed.value = { key: cacheKey(row) };
    } catch (cause) {
      if (signal.aborted) return;
      row.error = describeError(cause).message;
    } finally {
      if (!signal.aborted) row.loading = false;
    }
  }
  function retry(id: string) {
    const row = rows.value.find((item) => item.id === id);
    if (!row || row.loading) return;
    controller ??= new AbortController();
    return readRow(row, controller.signal);
  }

  const checkedAt = computed(() => Math.max(0, ...rows.value.map((row) => row.checkedAt ?? 0)) || null);
  return { rows, loading, error, checkedAt, refresh, retry, cancel };
}
