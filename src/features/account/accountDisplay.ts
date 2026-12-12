import type { AccountRow } from './useAccountStates.ts';
import type { PooledAccountState } from './accountState.ts';
import {
  quotaRemainingPercent,
  quotaAmounts,
  formatAmount,
  quotaLevel,
  quotaTitle,
  quotaShortLabel,
} from './accountState.ts';

export interface DisplayAccount {
  service: AccountRow;
  member?: PooledAccountState;
  rank: number;
  name: string;
}
// Pool order is a routing contract. Order a projection, never the provider or its members.
export function displayAccounts(rows: AccountRow[]): DisplayAccount[] {
  const accounts: DisplayAccount[] = [];
  for (const service of rows) {
    const bindings = service.bindings ?? [];
    if (service.state?.accounts?.length) {
      for (const member of service.state.accounts) {
        const binding = bindings.find((b) => b.id === member.account_id);
        accounts.push({
          service,
          member,
          rank: binding?.rank ?? Infinity,
          name: binding?.name || member.name || member.account_id,
        });
      }
    } else {
      accounts.push({ service, rank: firstRank(service), name: bindings.length === 1 ? bindings[0]!.name : '' });
    }
  }
  return accounts.sort((a, b) => a.rank - b.rank);
}
export function firstRank(row: AccountRow) {
  return Math.min(...(row.bindings ?? []).map((b) => b.rank));
}

export function firstReading(rows: AccountRow[]) {
  for (const { service, member, name, rank } of displayAccounts(rows)) {
    const state = member ? member.state : service.state;
    if (!state || service.error || member?.error || member?.error_code || state.failure) continue;
    const meters = (state.quotas ?? [])
      .filter((q) => quotaRemainingPercent(q) != null)
      .slice(0, 2)
      .map((q) => ({
        label: quotaShortLabel(q),
        title: quotaTitle(q, state.protocol),
        remaining: Math.round(quotaRemainingPercent(q)!),
        level: quotaLevel(q),
      }));
    const balance = state.balances?.find((b) => b.available != null || b.total != null);
    const amount =
      (balance && formatAmount(balance.available ?? balance.total, balance.currency, balance.minor_unit)) ||
      state.quotas?.map(quotaAmounts).find(Boolean);
    if (meters.length || amount)
      return {
        rank,
        name: name || service.label || service.id,
        brand: service.brand,
        meters,
        amount,
        checkedAt: service.checkedAt,
      };
  }
}
